import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { resolveStageAudioConfig, type AudioStage, type GameSettings } from '../shared/rules';
import { db, handleFirestoreError, OperationType } from './firebase';

// Stage-aware courtroom music engine backed by Firestore-persisted audio chunks
// with smooth volume ducking across narration / debate / verdict and Web Audio fallback.

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let loopTimer: number | null = null;
let activeOscillators: OscillatorNode[] = [];
let synthPlaying = false;

let htmlAudio: HTMLAudioElement | null = null;
let activeTrackId = '';
let volumeRampTimer: number | null = null;
let currentVolume = 0;

const blobUrlCache = new Map<string, string>();
const inflightTrackLoads = new Map<string, Promise<string>>();

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function loadFirestoreTrackBlobUrl(
  trackId: string,
  mime: string
): Promise<string> {
  if (!trackId) return '';
  const cached = blobUrlCache.get(trackId);
  if (cached) return cached;

  const inflight = inflightTrackLoads.get(trackId);
  if (inflight) return inflight;

  const promise = (async () => {
    const chunksPath = `audio_tracks/${trackId}/chunks`;
    try {
      const q = query(collection(db, chunksPath), orderBy('index', 'asc'), limit(40));
      const snap = await getDocs(q);
      if (snap.empty) return '';

      const parts: Uint8Array[] = [];
      let totalLen = 0;
      for (const docSnap of snap.docs) {
        const dataStr = String(docSnap.data().data ?? '');
        if (!dataStr) continue;
        const chunkBytes = base64ToUint8Array(dataStr);
        parts.push(chunkBytes);
        totalLen += chunkBytes.byteLength;
      }
      if (totalLen === 0) return '';

      const combined = new Uint8Array(totalLen);
      let offset = 0;
      for (const p of parts) {
        combined.set(p, offset);
        offset += p.byteLength;
      }

      const blob = new Blob([combined], { type: mime || 'audio/mpeg' });
      const url = URL.createObjectURL(blob);
      blobUrlCache.set(trackId, url);
      return url;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, chunksPath);
    } finally {
      inflightTrackLoads.delete(trackId);
    }
  })();

  inflightTrackLoads.set(trackId, promise);
  return promise;
}

export function evictCachedTrackBlobUrl(trackId: string): void {
  if (!trackId) return;
  const existing = blobUrlCache.get(trackId);
  if (existing) {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // Ignore revoke errors
    }
    blobUrlCache.delete(trackId);
  }
}

function getAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function clearVolumeRamp() {
  if (volumeRampTimer !== null) {
    window.clearInterval(volumeRampTimer);
    volumeRampTimer = null;
  }
}

function rampHtmlAudioVolume(el: HTMLAudioElement, targetVol: number) {
  clearVolumeRamp();
  const clampedTarget = Math.max(0, Math.min(1, targetVol));
  const startVol = el.volume;
  const diff = clampedTarget - startVol;
  if (Math.abs(diff) < 0.01) {
    el.volume = clampedTarget;
    currentVolume = clampedTarget;
    return;
  }
  const steps = 10;
  let step = 0;
  volumeRampTimer = window.setInterval(() => {
    step += 1;
    const progress = step / steps;
    const next = Math.max(0, Math.min(1, startVol + diff * progress));
    el.volume = next;
    currentVolume = next;
    if (step >= steps) {
      clearVolumeRamp();
    }
  }, 40);
}

function stopHtmlAudio() {
  clearVolumeRamp();
  if (htmlAudio) {
    try {
      htmlAudio.pause();
      htmlAudio.removeAttribute('src');
      htmlAudio.load();
    } catch {
      // Ignore cleanup errors
    }
    htmlAudio = null;
  }
  activeTrackId = '';
}

function playWarmNote(
  ctx: AudioContext,
  dest: AudioNode,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  gainAmount: number,
  type: OscillatorType = 'triangle'
) {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const noteGain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  noteGain.gain.setValueAtTime(0.0001, now);
  noteGain.gain.exponentialRampToValueAtTime(gainAmount, now + Math.min(0.4, durationSec * 0.25));
  noteGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(noteGain);
  noteGain.connect(dest);
  osc.start(now);
  osc.stop(now + durationSec + 0.05);
  activeOscillators.push(osc);
  osc.onended = () => {
    activeOscillators = activeOscillators.filter((o) => o !== osc);
  };
}

function scheduleDebateBar() {
  const ctx = audioCtx;
  const dest = masterGain;
  if (!ctx || !dest || !synthPlaying) return;

  const chords: Array<{ bass: number; pad: number[]; pulse: number[] }> = [
    { bass: 73.42, pad: [146.83, 220.0, 261.63], pulse: [293.66, 349.23, 440.0, 349.23] },
    { bass: 58.27, pad: [116.54, 174.61, 220.0], pulse: [233.08, 293.66, 349.23, 293.66] },
    { bass: 98.0, pad: [146.83, 196.0, 233.08], pulse: [293.66, 392.0, 466.16, 392.0] },
    { bass: 110.0, pad: [164.81, 220.0, 277.18], pulse: [329.63, 440.0, 554.37, 440.0] },
  ];

  let offset = 0;
  for (const chord of chords) {
    playWarmNote(ctx, dest, chord.bass, offset, 3.8, 0.22, 'sine');
    for (const freq of chord.pad) {
      playWarmNote(ctx, dest, freq, offset, 3.8, 0.06, 'triangle');
    }
    chord.pulse.forEach((freq, idx) => {
      playWarmNote(ctx, dest, freq, offset + idx * 0.95, 1.1, 0.055, 'sine');
    });
    offset += 4;
  }
}

function startOrUpdateSynth(targetVolume: number): boolean {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return false;
  const synthGain = Math.max(0.001, Math.min(0.45, targetVolume * 0.35));

  try {
    if (!audioCtx || audioCtx.state === 'closed') {
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }

    if (synthPlaying && masterGain) {
      masterGain.gain.cancelScheduledValues(audioCtx.currentTime);
      masterGain.gain.setValueAtTime(Math.max(0.001, masterGain.gain.value), audioCtx.currentTime);
      masterGain.gain.exponentialRampToValueAtTime(synthGain, audioCtx.currentTime + 0.45);
      currentVolume = targetVolume;
      return true;
    }

    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(950, audioCtx.currentTime);

    masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(0.001, audioCtx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(synthGain, audioCtx.currentTime + 0.9);

    masterGain.connect(filter);
    filter.connect(audioCtx.destination);

    synthPlaying = true;
    currentVolume = targetVolume;
    scheduleDebateBar();
    loopTimer = window.setInterval(() => {
      scheduleDebateBar();
    }, 15_800);
    return true;
  } catch {
    synthPlaying = false;
    return false;
  }
}

function stopSynth(): void {
  synthPlaying = false;
  if (loopTimer !== null) {
    window.clearInterval(loopTimer);
    loopTimer = null;
  }
  if (masterGain && audioCtx && audioCtx.state !== 'closed') {
    try {
      masterGain.gain.cancelScheduledValues(audioCtx.currentTime);
      masterGain.gain.setValueAtTime(Math.max(0.001, masterGain.gain.value), audioCtx.currentTime);
      masterGain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.3);
    } catch {
      // Ignore fade-out issues
    }
  }
  window.setTimeout(() => {
    if (!synthPlaying) {
      activeOscillators.forEach((osc) => {
        try {
          osc.stop();
        } catch {
          // Ignore already stopped
        }
      });
      activeOscillators = [];
    }
  }, 350);
}

export async function syncCourtroomStageAudio(options: {
  userEnabled: boolean;
  stage: AudioStage | 'off';
  settings: GameSettings;
}): Promise<{ active: boolean; blocked: boolean }> {
  if (!options.userEnabled || options.stage === 'off') {
    stopCourtroomMusic();
    return { active: false, blocked: false };
  }

  const resolved = resolveStageAudioConfig(options.stage, options.settings);
  if (!resolved.enabled || resolved.volume <= 0) {
    stopCourtroomMusic();
    return { active: false, blocked: false };
  }

  if (resolved.trackId) {
    stopSynth();
    const needsLoad = !htmlAudio || activeTrackId !== resolved.trackId;
    if (needsLoad) {
      let blobUrl = '';
      try {
        blobUrl = await loadFirestoreTrackBlobUrl(resolved.trackId, resolved.mime);
      } catch {
        blobUrl = '';
      }
      if (blobUrl) {
        stopHtmlAudio();
        const el = new Audio(blobUrl);
        el.loop = true;
        el.volume = Math.max(0, Math.min(1, resolved.volume));
        htmlAudio = el;
        activeTrackId = resolved.trackId;
        currentVolume = el.volume;
      }
    } else if (htmlAudio) {
      rampHtmlAudioVolume(htmlAudio, resolved.volume);
    }

    if (htmlAudio && activeTrackId === resolved.trackId) {
      try {
        if (htmlAudio.paused) {
          await htmlAudio.play();
        }
        return { active: true, blocked: false };
      } catch {
        return { active: false, blocked: true };
      }
    }
  }

  // Fallback to procedural Web Audio underscore
  stopHtmlAudio();
  const started = startOrUpdateSynth(resolved.volume);
  return { active: started, blocked: !started };
}

export function startCourtroomMusic(volume = 0.45): boolean {
  stopHtmlAudio();
  return startOrUpdateSynth(volume);
}

export function stopCourtroomMusic(): void {
  stopHtmlAudio();
  stopSynth();
  currentVolume = 0;
}

export function isCourtroomMusicActive(): boolean {
  return synthPlaying || Boolean(htmlAudio && !htmlAudio.paused);
}

export function getCurrentMusicVolume(): number {
  return currentVolume;
}
