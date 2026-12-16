import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  applyPointsDelta,
  calculateRankTitle,
  DEFAULT_GAME_SETTINGS,
  detectValidAudioFormatClient,
  getTournamentRoundLabel,
  isUserOnline,
  MAX_SKILLS_PER_DEBATE,
  normalizeUsername,
  resolveDebateSubmissionState,
  resolveMatchedBranch,
  selectRandomMatchGroup,
  unlockTurnTimerAfterNarration,
  validateAnnouncementPayload,
  validateFeedbackPayload,
  validateFullName,
  validatePhoneNumber,
  validateUsername,
  validateWhatsAppGroupUrl,
  type AdminPlatformAnalytics,
  type AudioStage,
  type FeedbackCategory,
  type GameSettings,
  type LegalBranch,
  type MatchKind,
  type MatchMode,
  type NotificationKind,
  type SpecialEventComplexity,
  type TeamSide,
} from '../shared/rules';
import type {
  ActiveMatchSummary,
  AdminAnalyticsInsight,
  AdminAnnouncement,
  AppNotification,
  CaseData,
  EventBracketMatch,
  EventRegistration,
  FeedbackItem,
  FriendItem,
  FriendRequestItem,
  MatchInviteItem,
  MatchmakingTicket,
  MatchMessage,
  MatchParticipant,
  MatchRoomState,
  OpenMatchItem,
  RecentMatchSummary,
  SocialSyncResponse,
  SpecialEvent,
  UserProfile,
  VerdictData,
} from '../types';
import { apiRequest } from './api';
import { evictCachedTrackBlobUrl } from './audio';
import { ADMIN_EMAIL, db, handleFirestoreError, OperationType } from './firebase';

function tsToIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (val instanceof Date) return val.toISOString();
  const maybeTs = val as Partial<Timestamp>;
  if (typeof maybeTs.toDate === 'function') {
    return maybeTs.toDate().toISOString();
  }
  return new Date().toISOString();
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function suggestUsernameFromFirebaseUser(fbUser: FirebaseUser): string {
  const baseSource =
    fbUser.displayName || (fbUser.email ? fbUser.email.split('@')[0] : 'litigante');
  const cleaned = baseSource
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 18);
  return cleaned.length >= 3 ? cleaned : `litigante_${fbUser.uid.slice(0, 5).toLowerCase()}`;
}

function mapUserDoc(uid: string, d: Record<string, unknown>): UserProfile {
  return {
    id: uid,
    full_name:
      typeof d.full_name === 'string' && d.full_name.trim()
        ? d.full_name.trim()
        : undefined,
    username: String(d.username ?? ''),
    email: typeof d.email === 'string' ? d.email : undefined,
    phone_number:
      typeof d.phone_number === 'string' && d.phone_number.trim()
        ? d.phone_number.trim()
        : undefined,
    role: d.role === 'ADMIN' ? 'ADMIN' : 'USER',
    points: Number(d.points ?? 0),
    rank_title: String(d.rank_title ?? 'Estudiante de 1er Ciclo'),
    is_premium: Number(d.is_premium ?? 0),
    is_banned: Number(d.is_banned ?? 0),
    tutorial_completed: Number(d.tutorial_completed ?? 0),
    last_seen: tsToIso(d.last_seen),
    created_at: tsToIso(d.createdAt),
  };
}

export function mapUserDocPublic(uid: string, d: Record<string, unknown>): UserProfile {
  return mapUserDoc(uid, d);
}

export async function sendAppNotification(params: {
  recipientId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  link?: string;
  actorUsername?: string;
}): Promise<void> {
  const notifId = makeDocId('notif');
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      recipient_id: params.recipientId.slice(0, 128),
      kind: params.kind.slice(0, 48),
      title: params.title.trim().slice(0, 140) || 'Notificación del Tribunal',
      body: params.body.trim().slice(0, 580) || 'Tienes una actualización.',
      link: (params.link ?? '/').slice(0, 160),
      read: false,
      actor_username: (params.actorUsername ?? '').slice(0, 40),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking notification failure should never interrupt core operations
  }
}

function mapSettingsDoc(d?: Record<string, unknown>): GameSettings {
  if (!d) return { ...DEFAULT_GAME_SETTINGS };
  return {
    id: 'global',
    intro_sec: Number(d.intro_sec ?? DEFAULT_GAME_SETTINGS.intro_sec),
    opening_sec: Number(d.opening_sec ?? DEFAULT_GAME_SETTINGS.opening_sec),
    debate_sec: Number(d.debate_sec ?? DEFAULT_GAME_SETTINGS.debate_sec),
    judge_q_sec: Number(d.judge_q_sec ?? DEFAULT_GAME_SETTINGS.judge_q_sec),
    closing_sec: Number(d.closing_sec ?? DEFAULT_GAME_SETTINGS.closing_sec),
    points_win: Number(d.points_win ?? DEFAULT_GAME_SETTINGS.points_win),
    points_loss: Number(d.points_loss ?? DEFAULT_GAME_SETTINGS.points_loss),
    whatsapp_phone: String(d.whatsapp_phone ?? DEFAULT_GAME_SETTINGS.whatsapp_phone),
    whatsapp_group_url: String(d.whatsapp_group_url ?? ''),
    judge_strictness:
      d.judge_strictness === 'MODERADO' ||
      d.judge_strictness === 'IMPLACABLE' ||
      d.judge_strictness === 'ALTO'
        ? d.judge_strictness
        : 'ALTO',
    music_enabled: Number(d.music_enabled ?? 1),
    music_narration_id: String(d.music_narration_id ?? ''),
    music_narration_name: String(d.music_narration_name ?? ''),
    music_narration_mime: String(d.music_narration_mime ?? ''),
    music_narration_chunks: Number(d.music_narration_chunks ?? 0),
    music_debate_id: String(d.music_debate_id ?? ''),
    music_debate_name: String(d.music_debate_name ?? ''),
    music_debate_mime: String(d.music_debate_mime ?? ''),
    music_debate_chunks: Number(d.music_debate_chunks ?? 0),
    music_verdict_id: String(d.music_verdict_id ?? ''),
    music_verdict_name: String(d.music_verdict_name ?? ''),
    music_verdict_mime: String(d.music_verdict_mime ?? ''),
    music_verdict_chunks: Number(d.music_verdict_chunks ?? 0),
    music_vol_narration: Number(d.music_vol_narration ?? 45),
    music_vol_debate: Number(d.music_vol_debate ?? 15),
    music_vol_verdict: Number(d.music_vol_verdict ?? 50),
  };
}

function sanitizeSettingsForWrite(s: GameSettings) {
  const clampInt = (n: unknown, min: number, max: number, def: number) => {
    const v = Math.floor(Number(n));
    return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : def;
  };
  return {
    intro_sec: clampInt(s.intro_sec, 15, 180, 40),
    opening_sec: clampInt(s.opening_sec, 20, 300, 75),
    debate_sec: clampInt(s.debate_sec, 20, 300, 90),
    judge_q_sec: clampInt(s.judge_q_sec, 15, 180, 45),
    closing_sec: clampInt(s.closing_sec, 20, 300, 60),
    points_win: clampInt(s.points_win, 5, 100, 25),
    points_loss: clampInt(s.points_loss, -100, 0, -15),
    whatsapp_phone:
      String(s.whatsapp_phone ?? '').replace(/[^0-9]/g, '').slice(0, 24) || '51986460981',
    whatsapp_group_url: (() => {
      const check = validateWhatsAppGroupUrl(String(s.whatsapp_group_url ?? ''));
      return check.valid ? check.normalized : '';
    })(),
    judge_strictness: (
      s.judge_strictness === 'MODERADO' || s.judge_strictness === 'IMPLACABLE'
        ? s.judge_strictness
        : 'ALTO'
    ) as GameSettings['judge_strictness'],
    music_enabled: s.music_enabled ? 1 : 0,
    music_narration_id: String(s.music_narration_id ?? '').slice(0, 128),
    music_narration_name: String(s.music_narration_name ?? '').slice(0, 160),
    music_narration_mime: String(s.music_narration_mime ?? '').slice(0, 64),
    music_narration_chunks: clampInt(s.music_narration_chunks, 0, 40, 0),
    music_debate_id: String(s.music_debate_id ?? '').slice(0, 128),
    music_debate_name: String(s.music_debate_name ?? '').slice(0, 160),
    music_debate_mime: String(s.music_debate_mime ?? '').slice(0, 64),
    music_debate_chunks: clampInt(s.music_debate_chunks, 0, 40, 0),
    music_verdict_id: String(s.music_verdict_id ?? '').slice(0, 128),
    music_verdict_name: String(s.music_verdict_name ?? '').slice(0, 160),
    music_verdict_mime: String(s.music_verdict_mime ?? '').slice(0, 64),
    music_verdict_chunks: clampInt(s.music_verdict_chunks, 0, 40, 0),
    music_vol_narration: clampInt(s.music_vol_narration, 0, 100, 45),
    music_vol_debate: clampInt(s.music_vol_debate, 0, 100, 15),
    music_vol_verdict: clampInt(s.music_vol_verdict, 0, 100, 50),
  };
}

// ---------- SETTINGS ----------

export async function fetchGlobalSettings(): Promise<GameSettings> {
  const path = 'settings/global';
  try {
    const snap = await getDoc(doc(db, 'settings', 'global'));
    return snap.exists() ? mapSettingsDoc(snap.data()) : { ...DEFAULT_GAME_SETTINGS };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateGlobalSettings(settings: GameSettings): Promise<GameSettings> {
  const path = 'settings/global';
  const clean = sanitizeSettingsForWrite(settings);
  try {
    await setDoc(doc(db, 'settings', 'global'), {
      ...clean,
      updatedAt: serverTimestamp(),
    });
    return { id: 'global', ...clean };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function uploadStageAudioTrack(
  stage: AudioStage,
  file: File,
  uploaderUid: string,
  currentSettings: GameSettings
): Promise<GameSettings> {
  const MAX_BYTES = 14 * 1024 * 1024;
  if (file.size <= 0 || file.size > MAX_BYTES) {
    throw new Error('El archivo de audio debe pesar entre 1 byte y 14 MB.');
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const detected = detectValidAudioFormatClient(bytes, file.type || '');
  if (!detected) {
    throw new Error('Formato inválido. Sube un archivo real MP3, WAV, OGG, M4A o WEBM.');
  }

  const CHUNK_BYTES = 450_000;
  const chunkCount = Math.ceil(bytes.byteLength / CHUNK_BYTES);
  if (chunkCount > 40) {
    throw new Error('El archivo excede el máximo de fragmentos permitidos.');
  }

  const trackId = makeDocId(`track_${stage}`);
  const displayName =
    (file.name || `${stage}.${detected.ext}`)
      .replace(/[^\w.\- ()áéíóúÁÉÍÓÚñÑ]/g, '')
      .slice(0, 150) || `pista_${stage}.${detected.ext}`;

  const oldTrackId =
    stage === 'narration'
      ? currentSettings.music_narration_id
      : stage === 'debate'
      ? currentSettings.music_debate_id
      : currentSettings.music_verdict_id;
  const oldChunks =
    stage === 'narration'
      ? currentSettings.music_narration_chunks
      : stage === 'debate'
      ? currentSettings.music_debate_chunks
      : currentSettings.music_verdict_chunks;

  const updatedSettings: GameSettings = {
    ...currentSettings,
    ...(stage === 'narration'
      ? {
          music_narration_id: trackId,
          music_narration_name: displayName,
          music_narration_mime: detected.mime,
          music_narration_chunks: chunkCount,
        }
      : stage === 'debate'
      ? {
          music_debate_id: trackId,
          music_debate_name: displayName,
          music_debate_mime: detected.mime,
          music_debate_chunks: chunkCount,
        }
      : {
          music_verdict_id: trackId,
          music_verdict_name: displayName,
          music_verdict_mime: detected.mime,
          music_verdict_chunks: chunkCount,
        }),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'audio_tracks', trackId), {
      trackId,
      stage,
      name: displayName,
      mime: detected.mime,
      chunkCount,
      byteLength: bytes.byteLength,
      uploadedBy: uploaderUid,
      createdAt: serverTimestamp(),
    });

    for (let i = 0; i < chunkCount; i++) {
      const start = i * CHUNK_BYTES;
      const end = Math.min(bytes.byteLength, start + CHUNK_BYTES);
      const b64 = uint8ArrayToBase64(bytes.subarray(start, end));
      batch.set(doc(db, 'audio_tracks', trackId, 'chunks', `c_${i}`), {
        index: i,
        data: b64,
        uploadedBy: uploaderUid,
      });
    }

    batch.set(doc(db, 'settings', 'global'), {
      ...sanitizeSettingsForWrite(updatedSettings),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `audio_tracks/${trackId}`);
  }

  // Clean up previous track asynchronously if replaced
  if (oldTrackId) {
    evictCachedTrackBlobUrl(oldTrackId);
    void deleteTrackDocsBestEffort(oldTrackId, oldChunks);
  }

  return updatedSettings;
}

async function deleteTrackDocsBestEffort(trackId: string, chunkCountHint = 0): Promise<void> {
  if (!trackId) return;
  try {
    const batch = writeBatch(db);
    const snap = await getDocs(query(collection(db, 'audio_tracks', trackId, 'chunks'), limit(40)));
    snap.docs.forEach((d) => batch.delete(d.ref));
    if (snap.empty && chunkCountHint > 0) {
      for (let i = 0; i < chunkCountHint; i++) {
        batch.delete(doc(db, 'audio_tracks', trackId, 'chunks', `c_${i}`));
      }
    }
    batch.delete(doc(db, 'audio_tracks', trackId));
    await batch.commit();
  } catch {
    // Ignore best-effort cleanup failure
  }
}

export async function clearStageAudioTrack(
  stage: AudioStage,
  currentSettings: GameSettings
): Promise<GameSettings> {
  const oldTrackId =
    stage === 'narration'
      ? currentSettings.music_narration_id
      : stage === 'debate'
      ? currentSettings.music_debate_id
      : currentSettings.music_verdict_id;
  const oldChunks =
    stage === 'narration'
      ? currentSettings.music_narration_chunks
      : stage === 'debate'
      ? currentSettings.music_debate_chunks
      : currentSettings.music_verdict_chunks;

  const next: GameSettings = {
    ...currentSettings,
    ...(stage === 'narration'
      ? {
          music_narration_id: '',
          music_narration_name: '',
          music_narration_mime: '',
          music_narration_chunks: 0,
        }
      : stage === 'debate'
      ? {
          music_debate_id: '',
          music_debate_name: '',
          music_debate_mime: '',
          music_debate_chunks: 0,
        }
      : {
          music_verdict_id: '',
          music_verdict_name: '',
          music_verdict_mime: '',
          music_verdict_chunks: 0,
        }),
  };

  const saved = await updateGlobalSettings(next);
  if (oldTrackId) {
    evictCachedTrackBlobUrl(oldTrackId);
    void deleteTrackDocsBestEffort(oldTrackId, oldChunks);
  }
  return saved;
}

// ---------- AUTH & USER ACCOUNTS ----------

async function ensureUsernameClaimHasEmail(
  username: string,
  email: string | null | undefined
): Promise<void> {
  const cleanHandle = normalizeUsername(username);
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanHandle || !cleanEmail) return;
  try {
    const claimRef = doc(db, 'usernames', cleanHandle);
    const claimSnap = await getDoc(claimRef);
    if (claimSnap.exists() && !claimSnap.data().email) {
      await updateDoc(claimRef, { email: cleanEmail });
    }
  } catch {
    // Non-critical backfill for legacy Google accounts
  }
}

export async function loadOrBootstrapUserAccount(fbUser: FirebaseUser): Promise<{
  user: UserProfile | null;
  needsUsername: boolean;
  whatsappPhone: string;
  bannedMessage?: string;
}> {
  const settings = await fetchGlobalSettings();
  const userRef = doc(db, 'users', fbUser.uid);

  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${fbUser.uid}`);
  }

  if (snap.exists()) {
    const profile = mapUserDoc(fbUser.uid, snap.data());
    void ensureUsernameClaimHasEmail(profile.username, fbUser.email || profile.email);
    if (profile.is_banned === 1) {
      return {
        user: profile,
        needsUsername: false,
        whatsappPhone: settings.whatsapp_phone,
        bannedMessage:
          'Tu cuenta ha sido suspendida por el administrador del Tribunal Digital.',
      };
    }
    return {
      user: profile,
      needsUsername: false,
      whatsappPhone: settings.whatsapp_phone,
    };
  }

  // First-time Admin bootstrap using verified Google Email
  const isBootAdmin =
    fbUser.emailVerified && fbUser.email?.toLowerCase() === ADMIN_EMAIL;

  if (isBootAdmin) {
    let adminHandle = 'sirio24';
    const existingClaim = await getDoc(doc(db, 'usernames', adminHandle));
    if (existingClaim.exists() && existingClaim.data().uid !== fbUser.uid) {
      adminHandle = `sirio24_${fbUser.uid.slice(0, 4).toLowerCase()}`;
    }

    const adminEmail = (fbUser.email || ADMIN_EMAIL).toLowerCase();
    const adminName = (fbUser.displayName || 'Administrador General').trim().slice(0, 120);

    const batch = writeBatch(db);
    batch.set(doc(db, 'usernames', adminHandle), {
      uid: fbUser.uid,
      email: adminEmail,
      createdAt: serverTimestamp(),
    });
    batch.set(userRef, {
      uid: fbUser.uid,
      full_name: adminName.length >= 2 ? adminName : 'Administrador General',
      username: adminHandle,
      email: adminEmail,
      role: 'ADMIN',
      points: 0,
      rank_title: 'Estudiante de 1er Ciclo',
      is_premium: 1,
      is_banned: 0,
      tutorial_completed: 1,
      last_seen: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'public_profiles', fbUser.uid), {
      uid: fbUser.uid,
      username: adminHandle,
      points: 0,
      rank_title: 'Estudiante de 1er Ciclo',
      is_premium: 1,
      is_banned: 0,
      last_seen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const settingsSnap = await getDoc(doc(db, 'settings', 'global'));
    if (!settingsSnap.exists()) {
      batch.set(doc(db, 'settings', 'global'), {
        ...sanitizeSettingsForWrite(DEFAULT_GAME_SETTINGS),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      const createdSnap = await getDoc(userRef);
      return {
        user: mapUserDoc(fbUser.uid, createdSnap.data() ?? {}),
        needsUsername: false,
        whatsappPhone: settings.whatsapp_phone,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${fbUser.uid}`);
    }
  }

  return {
    user: null,
    needsUsername: true,
    whatsappPhone: settings.whatsapp_phone,
  };
}

export async function claimUsernameAndCreateAccount(
  fbUser: FirebaseUser,
  desiredUsername: string,
  fullName: string,
  phoneNumber: string
): Promise<UserProfile> {
  const nameCheck = validateFullName(fullName);
  if (!nameCheck.valid) {
    throw new Error(nameCheck.error || 'Ingresa tus nombres y apellidos.');
  }
  const check = validateUsername(desiredUsername);
  if (!check.valid) {
    throw new Error(check.error || 'Nombre de usuario inválido.');
  }
  const phoneCheck = validatePhoneNumber(phoneNumber);
  if (!phoneCheck.valid) {
    throw new Error(phoneCheck.error || 'Ingresa un número de celular válido.');
  }

  const handle = check.normalized;
  const email = (fbUser.email || '').trim().toLowerCase();
  if (!email || !fbUser.emailVerified) {
    throw new Error('Tu cuenta de Google debe tener el correo verificado.');
  }

  const handleRef = doc(db, 'usernames', handle);
  const existingHandle = await getDoc(handleRef);
  if (existingHandle.exists() && existingHandle.data().uid !== fbUser.uid) {
    throw new Error(`El usuario @${handle} ya está registrado. Elige otro.`);
  }

  const userRef = doc(db, 'users', fbUser.uid);
  const batch = writeBatch(db);
  batch.set(handleRef, {
    uid: fbUser.uid,
    email,
    createdAt: serverTimestamp(),
  });
  batch.set(userRef, {
    uid: fbUser.uid,
    full_name: nameCheck.normalized,
    username: handle,
    email,
    phone_number: phoneCheck.normalized,
    role: 'USER',
    points: 0,
    rank_title: 'Estudiante de 1er Ciclo',
    is_premium: 0,
    is_banned: 0,
    tutorial_completed: 0,
    last_seen: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'public_profiles', fbUser.uid), {
    uid: fbUser.uid,
    username: handle,
    points: 0,
    rank_title: 'Estudiante de 1er Ciclo',
    is_premium: 0,
    is_banned: 0,
    last_seen: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    const snap = await getDoc(userRef);
    void sendAppNotification({
      recipientId: 'ADMIN',
      kind: 'NEW_USER_REGISTERED',
      title: 'Nuevo litigante registrado',
      body: `@${handle} (${nameCheck.normalized} · ${phoneCheck.normalized}) se registró con Google.`,
      link: '/admin',
      actorUsername: handle,
    });
    return mapUserDoc(fbUser.uid, snap.data() ?? {});
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${fbUser.uid}`);
  }
}

export async function heartbeatPresence(uid: string, tutorialCompleted?: number): Promise<void> {
  try {
    const batch = writeBatch(db);
    const userPatch: Record<string, unknown> = {
      last_seen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof tutorialCompleted === 'number') {
      userPatch.tutorial_completed = tutorialCompleted;
    }
    batch.update(doc(db, 'users', uid), userPatch);
    batch.update(doc(db, 'public_profiles', uid), {
      last_seen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch {
    // Heartbeat failures shouldn't crash active UI
  }
}

export async function markTutorialCompleted(uid: string): Promise<UserProfile> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      tutorial_completed: 1,
      last_seen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const snap = await getDoc(doc(db, 'users', uid));
    return mapUserDoc(uid, snap.data() ?? {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- ADMIN CONSOLE ----------

export interface AdminUserRow extends UserProfile {
  online: boolean;
}

export interface AdminMatchRow {
  id: string;
  code: string;
  mode: string;
  legal_branch: string;
  case_title: string;
  status: string;
  match_kind: string;
  winner_team: string | null;
  created_at: string;
}

export async function fetchAdminOverview(): Promise<{
  settings: GameSettings;
  users: AdminUserRow[];
  matches: AdminMatchRow[];
}> {
  try {
    const [settings, usersSnap, matchesSnap] = await Promise.all([
      fetchGlobalSettings(),
      getDocs(query(collection(db, 'users'), orderBy('createdAt', 'desc'), limit(100))),
      getDocs(query(collection(db, 'matches'), orderBy('createdAt', 'desc'), limit(100))),
    ]);

    const users: AdminUserRow[] = usersSnap.docs.map((d) => {
      const mapped = mapUserDoc(d.id, d.data());
      return { ...mapped, online: isUserOnline(mapped.last_seen) };
    });

    const matches: AdminMatchRow[] = matchesSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        code: String(data.code ?? ''),
        mode: String(data.mode ?? '1v1'),
        legal_branch: String(data.legal_branch ?? ''),
        case_title: String(data.case_title ?? ''),
        status: String(data.status ?? 'WAITING'),
        match_kind: String(data.match_kind ?? 'STANDARD'),
        winner_team: data.winner_team ? String(data.winner_team) : null,
        created_at: tsToIso(data.createdAt),
      };
    });

    return { settings, users, matches };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function adminUpdateUserFlags(
  targetUid: string,
  patch: { is_premium?: boolean; is_banned?: boolean },
  targetUsername?: string
): Promise<void> {
  const userPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  const pubPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof patch.is_premium === 'boolean') {
    const val = patch.is_premium ? 1 : 0;
    userPatch.is_premium = val;
    pubPatch.is_premium = val;
  }
  if (typeof patch.is_banned === 'boolean') {
    const val = patch.is_banned ? 1 : 0;
    userPatch.is_banned = val;
    pubPatch.is_banned = val;
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUid), userPatch);
    batch.update(doc(db, 'public_profiles', targetUid), pubPatch);
    await batch.commit();
    if (typeof patch.is_premium === 'boolean') {
      void sendAppNotification({
        recipientId: targetUid,
        kind: 'ADMIN_PREMIUM_UPDATE',
        title: patch.is_premium
          ? 'Habilidades Tácticas Activadas'
          : 'Acceso Premium Actualizado',
        body: patch.is_premium
          ? 'El Administrador habilitó tus habilidades tácticas IA en todas tus audiencias.'
          : 'El Administrador actualizó tu estado de habilidades tácticas.',
        link: '/',
        actorUsername: targetUsername || 'admin',
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function adminUpdateUserScore(
  targetUid: string,
  newPointsRaw: number,
  targetUsername?: string
): Promise<{ points: number; rank_title: string }> {
  const safePoints = Math.max(0, Math.min(1_000_000, Math.floor(Number(newPointsRaw) || 0)));
  const rankTitle = calculateRankTitle(safePoints);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUid), {
      points: safePoints,
      rank_title: rankTitle,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'public_profiles', targetUid), {
      points: safePoints,
      rank_title: rankTitle,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    void sendAppNotification({
      recipientId: targetUid,
      kind: 'ADMIN_SCORE_UPDATE',
      title: 'Puntaje Actualizado por Administración',
      body: `Tu puntaje fue ajustado a ${safePoints} pts (${rankTitle}).`,
      link: '/',
      actorUsername: targetUsername || 'admin',
    });

    return { points: safePoints, rank_title: rankTitle };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function adminDeleteUserAccount(
  targetUid: string,
  targetUsername: string
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', targetUid));
    batch.delete(doc(db, 'public_profiles', targetUid));
    const cleanHandle = normalizeUsername(targetUsername);
    if (cleanHandle) {
      batch.delete(doc(db, 'usernames', cleanHandle));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${targetUid}`);
  }
}

// ---------- LOBBY & SOCIAL ----------

export interface LobbySnapshotBundle {
  settings: GameSettings;
  friendshipsRaw: Array<{ id: string; data: Record<string, unknown> }>;
  invitesRaw: Array<{ id: string; data: Record<string, unknown> }>;
  publicMatchesRaw: Array<{ id: string; data: Record<string, unknown> }>;
  myMatchesRaw: Array<{ id: string; data: Record<string, unknown> }>;
  publicProfilesRaw: Array<{ id: string; data: Record<string, unknown> }>;
}

export function buildSocialSyncFromSnapshots(
  currentUser: UserProfile,
  bundle: LobbySnapshotBundle
): SocialSyncResponse {
  const profileMap = new Map<string, Record<string, unknown>>();
  for (const p of bundle.publicProfilesRaw) {
    profileMap.set(p.id, p.data);
  }

  const friends: FriendItem[] = [];
  const incomingRequests: FriendRequestItem[] = [];
  const outgoingRequests: FriendRequestItem[] = [];

  for (const f of bundle.friendshipsRaw) {
    const d = f.data;
    const reqId = String(d.requester_id ?? '');
    const addId = String(d.addressee_id ?? '');
    const status = String(d.status ?? 'PENDING');
    const otherId = reqId === currentUser.id ? addId : reqId;
    const otherPub = profileMap.get(otherId);
    const otherUsername =
      String(
        otherPub?.username ??
          (reqId === currentUser.id ? d.addressee_username : d.requester_username) ??
          'litigante'
      );
    const otherPoints = Number(otherPub?.points ?? 0);
    const otherRank = String(otherPub?.rank_title ?? 'Estudiante de 1er Ciclo');
    const otherPremium = Number(otherPub?.is_premium ?? 0);
    const otherLastSeen = tsToIso(otherPub?.last_seen ?? d.updatedAt);

    if (status === 'ACCEPTED') {
      friends.push({
        friendship_id: f.id,
        id: otherId,
        username: otherUsername,
        points: otherPoints,
        rank_title: otherRank,
        is_premium: otherPremium,
        last_seen: otherLastSeen,
        online: isUserOnline(otherLastSeen),
      });
    } else if (status === 'PENDING') {
      if (addId === currentUser.id) {
        incomingRequests.push({
          friendship_id: f.id,
          user_id: reqId,
          username: otherUsername,
          points: otherPoints,
          rank_title: otherRank,
          created_at: tsToIso(d.createdAt),
        });
      } else {
        outgoingRequests.push({
          friendship_id: f.id,
          user_id: addId,
          username: otherUsername,
          points: otherPoints,
          rank_title: otherRank,
          created_at: tsToIso(d.createdAt),
        });
      }
    }
  }

  const incomingInvites: MatchInviteItem[] = bundle.invitesRaw
    .filter((i) => String(i.data.status ?? '') === 'PENDING')
    .map((i) => ({
      invite_id: i.id,
      match_id: String(i.data.match_id ?? ''),
      team: i.data.team === 'A' ? 'A' : 'B',
      created_at: tsToIso(i.data.createdAt),
      code: String(i.data.match_code ?? ''),
      mode: i.data.mode === '2v2' ? '2v2' : '1v1',
      legal_branch: String(i.data.legal_branch ?? ''),
      case_title: String(i.data.case_title ?? ''),
      sender_username: String(i.data.sender_username ?? ''),
      sender_rank: String(i.data.sender_rank ?? ''),
    }));

  const openMatches: OpenMatchItem[] = bundle.publicMatchesRaw
    .filter((m) => String(m.data.status ?? '') === 'WAITING')
    .sort((a, b) => tsToIso(b.data.createdAt).localeCompare(tsToIso(a.data.createdAt)))
    .slice(0, 15)
    .map((m) => ({
      id: m.id,
      code: String(m.data.code ?? ''),
      mode: m.data.mode === '2v2' ? '2v2' : '1v1',
      legal_branch: String(m.data.legal_branch ?? ''),
      case_title: String(m.data.case_title ?? ''),
      status: String(m.data.status ?? 'WAITING'),
      created_at: tsToIso(m.data.createdAt),
      host_username: m.data.host_username ? String(m.data.host_username) : null,
      host_rank: m.data.host_rank ? String(m.data.host_rank) : null,
      host_points: Number(m.data.host_points ?? 0),
      participant_count: Number(m.data.participant_count ?? 1),
    }));

  const myActiveMatches: ActiveMatchSummary[] = [];
  const myRecentMatches: RecentMatchSummary[] = [];
  const sortedMine = [...bundle.myMatchesRaw].sort((a, b) =>
    tsToIso(b.data.createdAt).localeCompare(tsToIso(a.data.createdAt))
  );

  for (const m of sortedMine) {
    const d = m.data;
    const status = String(d.status ?? 'WAITING') as ActiveMatchSummary['status'];
    const teamAIds = Array.isArray(d.team_a_ids) ? (d.team_a_ids as string[]) : [];
    const team: TeamSide = teamAIds.includes(currentUser.id) ? 'A' : 'B';
    const matchKind = (
      d.match_kind === 'RANDOM' || d.match_kind === 'EVENT' ? d.match_kind : 'STANDARD'
    ) as MatchKind;
    if (status === 'WAITING' || status === 'ACTIVE' || status === 'DELIBERATING') {
      myActiveMatches.push({
        id: m.id,
        code: String(d.code ?? ''),
        mode: d.mode === '2v2' ? '2v2' : '1v1',
        legal_branch: String(d.legal_branch ?? ''),
        case_title: String(d.case_title ?? ''),
        status,
        current_phase: Number(d.current_phase ?? 0),
        team,
        match_kind: matchKind,
        event_id: d.event_id ? String(d.event_id) : undefined,
        event_round: typeof d.event_round === 'number' ? d.event_round : undefined,
      });
    } else if (status === 'FINISHED' && myRecentMatches.length < 30) {
      myRecentMatches.push({
        id: m.id,
        code: String(d.code ?? ''),
        mode: d.mode === '2v2' ? '2v2' : '1v1',
        legal_branch: String(d.legal_branch ?? ''),
        case_title: String(d.case_title ?? ''),
        winner_team: d.winner_team ? String(d.winner_team) : null,
        created_at: tsToIso(d.createdAt),
        team,
        points_delta:
          d.winner_team === 'DRAW'
            ? 5
            : d.winner_team === team
            ? bundle.settings.points_win
            : bundle.settings.points_loss,
        match_kind: matchKind,
        event_id: d.event_id ? String(d.event_id) : undefined,
        event_round: typeof d.event_round === 'number' ? d.event_round : undefined,
      });
    }
  }

  const leaderboard = [...bundle.publicProfilesRaw]
    .filter((p) => Number(p.data.is_banned ?? 0) === 0)
    .sort((a, b) => Number(b.data.points ?? 0) - Number(a.data.points ?? 0))
    .slice(0, 10)
    .map((p) => ({
      id: p.id,
      username: String(p.data.username ?? ''),
      points: Number(p.data.points ?? 0),
      rank_title: String(p.data.rank_title ?? 'Estudiante de 1er Ciclo'),
      is_premium: Number(p.data.is_premium ?? 0),
    }));

  return {
    user: currentUser,
    whatsapp_phone: bundle.settings.whatsapp_phone,
    whatsapp_group_url: bundle.settings.whatsapp_group_url || '',
    friends,
    incomingRequests,
    outgoingRequests,
    incomingInvites,
    openMatches,
    myActiveMatches,
    myRecentMatches,
    leaderboard,
  };
}

export function subscribeLobbySocial(
  currentUser: UserProfile,
  onData: (sync: SocialSyncResponse) => void,
  onError: (msg: string) => void
): () => void {
  const bundle: LobbySnapshotBundle = {
    settings: { ...DEFAULT_GAME_SETTINGS },
    friendshipsRaw: [],
    invitesRaw: [],
    publicMatchesRaw: [],
    myMatchesRaw: [],
    publicProfilesRaw: [],
  };

  let latestUser = currentUser;
  const emit = () => {
    onData(buildSocialSyncFromSnapshots(latestUser, bundle));
  };

  const unsubs: Array<() => void> = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'users', currentUser.id),
      (snap) => {
        if (snap.exists()) {
          latestUser = mapUserDoc(currentUser.id, snap.data());
          emit();
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${currentUser.id}`)
    )
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'settings', 'global'),
      (snap) => {
        bundle.settings = snap.exists()
          ? mapSettingsDoc(snap.data())
          : { ...DEFAULT_GAME_SETTINGS };
        emit();
      },
      () => {
        // Default settings stay active if doc doesn't exist yet
      }
    )
  );

  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'friendships'),
        where('users', 'array-contains', currentUser.id),
        limit(50)
      ),
      (snap) => {
        bundle.friendshipsRaw = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
        emit();
      },
      (err) => {
        onError('Error al sincronizar amistades.');
        handleFirestoreError(err, OperationType.LIST, 'friendships');
      }
    )
  );

  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'invites'),
        where('receiver_id', '==', currentUser.id),
        limit(25)
      ),
      (snap) => {
        bundle.invitesRaw = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
        emit();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'invites')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'matches'), where('is_public', '==', true), limit(40)),
      (snap) => {
        bundle.publicMatchesRaw = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
        emit();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'matches')
    )
  );

  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'matches'),
        where('participant_ids', 'array-contains', currentUser.id),
        limit(50)
      ),
      (snap) => {
        bundle.myMatchesRaw = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
        emit();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'matches')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'public_profiles'), orderBy('points', 'desc'), limit(50)),
      (snap) => {
        bundle.publicProfilesRaw = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
        emit();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'public_profiles')
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

export async function searchPublicProfiles(
  rawQuery: string,
  myUid: string,
  existingFriendships: {
    friends: FriendItem[];
    incomingRequests: FriendRequestItem[];
    outgoingRequests: FriendRequestItem[];
  }
) {
  const clean = normalizeUsername(rawQuery);
  if (!clean) return [];

  const compactClean = clean.replace(/\s+/g, '');
  const underscoreClean = clean.replace(/\s+/g, '_');
  const exactHandleCandidate = /^[a-z0-9_]{3,24}$/.test(underscoreClean)
    ? underscoreClean
    : '';

  try {
    const [snap, exactClaimSnap] = await Promise.all([
      getDocs(query(collection(db, 'public_profiles'), orderBy('points', 'desc'), limit(100))),
      exactHandleCandidate
        ? getDoc(doc(db, 'usernames', exactHandleCandidate)).catch(() => null)
        : Promise.resolve(null),
    ]);

    const candidateDocs = [...snap.docs.map((d) => ({ id: d.id, data: d.data() }))];
    const seenIds = new Set(candidateDocs.map((d) => d.id));

    if (exactClaimSnap && exactClaimSnap.exists()) {
      const exactUid = String(exactClaimSnap.data().uid ?? '');
      if (exactUid && exactUid !== myUid && !seenIds.has(exactUid)) {
        const exactPubSnap = await getDoc(doc(db, 'public_profiles', exactUid)).catch(() => null);
        if (exactPubSnap && exactPubSnap.exists()) {
          candidateDocs.unshift({ id: exactPubSnap.id, data: exactPubSnap.data() });
          seenIds.add(exactPubSnap.id);
        }
      }
    }

    const results = [];
    for (const d of candidateDocs) {
      if (d.id === myUid) continue;
      const data = d.data;
      if (Number(data.is_banned ?? 0) === 1) continue;
      const uname = String(data.username ?? '');
      const matches =
        uname.includes(clean) ||
        (compactClean && uname.includes(compactClean)) ||
        (underscoreClean && uname.includes(underscoreClean));
      if (!matches) continue;

      let relation: 'NONE' | 'ACCEPTED' | 'PENDING_OUT' | 'PENDING_IN' = 'NONE';
      let friendshipId: string | null = null;

      const fAccepted = existingFriendships.friends.find((f) => f.id === d.id);
      const fIn = existingFriendships.incomingRequests.find((f) => f.user_id === d.id);
      const fOut = existingFriendships.outgoingRequests.find((f) => f.user_id === d.id);

      if (fAccepted) {
        relation = 'ACCEPTED';
        friendshipId = fAccepted.friendship_id;
      } else if (fIn) {
        relation = 'PENDING_IN';
        friendshipId = fIn.friendship_id;
      } else if (fOut) {
        relation = 'PENDING_OUT';
        friendshipId = fOut.friendship_id;
      }

      results.push({
        id: d.id,
        username: uname,
        points: Number(data.points ?? 0),
        rank_title: String(data.rank_title ?? 'Estudiante de 1er Ciclo'),
        is_premium: Number(data.is_premium ?? 0),
        online: isUserOnline(tsToIso(data.last_seen)),
        relation,
        friendshipId,
      });
    }
    return results.slice(0, 15);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'public_profiles');
  }
}

export async function sendFriendRequest(
  me: UserProfile,
  target: { id: string; username: string }
): Promise<void> {
  if (!target.id || target.id === me.id) {
    throw new Error('No puedes enviarte solicitud de amistad a ti mismo.');
  }
  const reqHandle = normalizeUsername(me.username);
  const addHandle = normalizeUsername(target.username);
  if (!reqHandle || !addHandle) {
    throw new Error('Nombre de usuario inválido para enviar solicitud.');
  }

  const pair = [me.id, target.id].sort();
  const fid = `${pair[0]}_${pair[1]}`;
  const ref = doc(db, 'friendships', fid);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const status = String(existingSnap.data().status ?? '');
      if (status === 'ACCEPTED') {
        throw new Error(`Ya eres amigo de @${addHandle}.`);
      }
      throw new Error(`Ya existe una solicitud pendiente con @${addHandle}.`);
    }
    await setDoc(ref, {
      users: pair,
      requester_id: me.id,
      requester_username: reqHandle,
      addressee_id: target.id,
      addressee_username: addHandle,
      status: 'PENDING',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    void sendAppNotification({
      recipientId: target.id,
      kind: 'FRIEND_REQUEST',
      title: 'Nueva solicitud de amistad',
      body: `@${reqHandle} quiere agregarte a su red de litigantes.`,
      link: '/',
      actorUsername: reqHandle,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Ya existe una solicitud') ||
        error.message.includes('Ya eres amigo'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, `friendships/${fid}`);
  }
}

export async function respondFriendRequest(
  friendshipId: string,
  action: 'ACCEPT' | 'REJECT'
): Promise<void> {
  const ref = doc(db, 'friendships', friendshipId);
  try {
    if (action === 'ACCEPT') {
      const snap = await getDoc(ref);
      await updateDoc(ref, {
        status: 'ACCEPTED',
        updatedAt: serverTimestamp(),
      });
      if (snap.exists()) {
        const d = snap.data();
        const requesterId = String(d.requester_id ?? '');
        const addresseeUsername = String(d.addressee_username ?? 'litigante');
        if (requesterId) {
          void sendAppNotification({
            recipientId: requesterId,
            kind: 'FRIEND_ACCEPTED',
            title: '¡Solicitud de amistad aceptada!',
            body: `@${addresseeUsername} aceptó tu solicitud y ya pueden retarse a debate.`,
            link: '/',
            actorUsername: addresseeUsername,
          });
        }
      }
    } else {
      const batch = writeBatch(db);
      batch.delete(ref);
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(
      error,
      action === 'ACCEPT' ? OperationType.UPDATE : OperationType.DELETE,
      `friendships/${friendshipId}`
    );
  }
}

// ---------- MATCH CREATION, JOIN & REAL-TIME SYNC ----------

export async function createMatchRoom(
  host: UserProfile,
  params: {
    mode: MatchMode;
    legalBranch: LegalBranch;
    isPublic: boolean;
    matchKind?: MatchKind;
  }
): Promise<{ matchId: string; code: string; caseData: CaseData }> {
  let recentTitles: string[] = [];
  try {
    const recentSnap = await getDocs(
      query(collection(db, 'matches'), where('is_public', '==', true), limit(25))
    );
    recentTitles = recentSnap.docs
      .map((d) => String(d.data().case_title ?? ''))
      .filter(Boolean);
  } catch {
    recentTitles = [];
  }

  const { caseData } = await apiRequest<{ caseData: CaseData }>('/api/gemini/case', {
    method: 'POST',
    body: JSON.stringify({
      legalBranch: params.legalBranch,
      recentTitles,
      seed: Date.now(),
    }),
  });

  const matchId = makeDocId('match');
  const code = generateRoomCode();
  const rawTitle = (caseData.titulo || 'Audiencia Jurídica').trim().slice(0, 240);
  const cleanTitle = rawTitle.length >= 3 ? rawTitle : 'Audiencia Jurídica';
  const hostHandle = normalizeUsername(host.username) || 'litigante';

  const batch = writeBatch(db);
  batch.set(doc(db, 'matches', matchId), {
    code,
    mode: params.mode,
    legal_branch: params.legalBranch,
    case_title: cleanTitle,
    case_data: {
      titulo: cleanTitle,
      narracion_voz: String(caseData.narracion_voz ?? '').slice(0, 1950),
      contexto_hechos: String(caseData.contexto_hechos ?? '').slice(0, 2950),
      postura_a_favor: String(caseData.postura_a_favor ?? '').slice(0, 1950),
      postura_en_contra: String(caseData.postura_en_contra ?? '').slice(0, 1950),
      leyes_en_conflicto:
        Array.isArray(caseData.leyes_en_conflicto) && caseData.leyes_en_conflicto.length > 0
          ? caseData.leyes_en_conflicto.slice(0, 8).map((l) => String(l).slice(0, 190))
          : ['Constitución Política del Perú'],
    },
    status: 'WAITING',
    current_phase: 0,
    current_turn_team: 'A',
    turn_step: 0,
    phase_ends_at: null,
    awaiting_turn_narration: false,
    narration_message_id: '',
    narration_speaker_name: '',
    narration_team: '',
    narration_text: '',
    narration_duration_sec: 0,
    winner_team: '',
    ai_verdict: null,
    judge_question: '',
    is_public: params.isPublic,
    match_kind: params.matchKind ?? 'STANDARD',
    host_user_id: host.id,
    host_username: hostHandle,
    host_rank: (host.rank_title || 'Estudiante de 1er Ciclo').slice(0, 64),
    host_points: host.points,
    participant_ids: [host.id],
    team_a_ids: [host.id],
    team_b_ids: [],
    participant_count: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'matches', matchId, 'participants', host.id), {
    uid: host.id,
    match_id: matchId,
    username: hostHandle,
    team: 'A',
    role_label: 'Litigante Principal (A Favor)',
    skills_used: 0,
    points_delta: 0,
    points_applied: false,
    points: host.points,
    rank_title: host.rank_title,
    is_premium: host.is_premium,
    last_seen: serverTimestamp(),
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'room_codes', code), {
    match_id: matchId,
    host_user_id: host.id,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { matchId, code, caseData };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `matches/${matchId}`);
  }
}

export async function joinMatchRoom(
  me: UserProfile,
  target: { matchId?: string; code?: string }
): Promise<string> {
  let matchId = target.matchId || '';
  if (!matchId && target.code) {
    const cleanCode = target.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleanCode) {
      throw new Error('Ingresa un código de sala válido.');
    }
    const codeSnap = await getDoc(doc(db, 'room_codes', cleanCode));
    if (!codeSnap.exists()) {
      throw new Error(`No existe ninguna sala activa con el código ${cleanCode}.`);
    }
    matchId = String(codeSnap.data().match_id ?? '');
  }

  if (!matchId) {
    throw new Error('Sala no encontrada.');
  }

  const matchRef = doc(db, 'matches', matchId);
  const matchSnap = await getDoc(matchRef);
  if (!matchSnap.exists()) {
    throw new Error('La sala solicitada no existe.');
  }
  const m = matchSnap.data();
  const participantIds = Array.isArray(m.participant_ids) ? (m.participant_ids as string[]) : [];

  if (participantIds.includes(me.id)) {
    return matchId;
  }

  if (m.status === 'CANCELLED') {
    throw new Error('Esta sala fue cancelada por sus participantes.');
  }

  if (m.status !== 'WAITING') {
    throw new Error('Esta audiencia ya inició o finalizó.');
  }

  const mode = m.mode === '2v2' ? '2v2' : '1v1';
  const maxPerTeam = mode === '2v2' ? 2 : 1;
  const maxTotal = maxPerTeam * 2;
  if (participantIds.length >= maxTotal) {
    throw new Error('La sala ya alcanzó el cupo máximo de litigantes.');
  }

  const teamA = Array.isArray(m.team_a_ids) ? [...(m.team_a_ids as string[])] : [];
  const teamB = Array.isArray(m.team_b_ids) ? [...(m.team_b_ids as string[])] : [];

  let chosenTeam: TeamSide = 'B';
  if (teamB.length < maxPerTeam) {
    chosenTeam = 'B';
    teamB.push(me.id);
  } else if (teamA.length < maxPerTeam) {
    chosenTeam = 'A';
    teamA.push(me.id);
  } else {
    throw new Error('Ambos estrados están completos.');
  }

  const nextParticipants = [...participantIds, me.id];
  const roleLabel =
    chosenTeam === 'A' ? 'Litigante (A Favor)' : 'Litigante (En Contra)';

  const batch = writeBatch(db);
  batch.set(doc(db, 'matches', matchId, 'participants', me.id), {
    uid: me.id,
    match_id: matchId,
    username: me.username,
    team: chosenTeam,
    role_label: roleLabel,
    skills_used: 0,
    points_delta: 0,
    points_applied: false,
    points: me.points,
    rank_title: me.rank_title,
    is_premium: me.is_premium,
    last_seen: serverTimestamp(),
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(matchRef, {
    participant_ids: nextParticipants,
    team_a_ids: teamA,
    team_b_ids: teamB,
    participant_count: nextParticipants.length,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return matchId;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `matches/${matchId}`);
  }
}

export async function sendChallengeInvite(
  sender: UserProfile,
  params: { targetUserId: string; mode: MatchMode; legalBranch: LegalBranch }
): Promise<string> {
  const created = await createMatchRoom(sender, {
    mode: params.mode,
    legalBranch: params.legalBranch,
    isPublic: false,
  });

  const inviteId = makeDocId('inv');
  const rawInviteTitle = (created.caseData.titulo || 'Audiencia Jurídica').trim().slice(0, 240);
  const cleanInviteTitle = rawInviteTitle.length >= 3 ? rawInviteTitle : 'Audiencia Jurídica';
  try {
    await setDoc(doc(db, 'invites', inviteId), {
      match_id: created.matchId,
      match_code: created.code,
      mode: params.mode,
      legal_branch: params.legalBranch,
      case_title: cleanInviteTitle,
      sender_id: sender.id,
      sender_username: normalizeUsername(sender.username) || 'litigante',
      sender_rank: (sender.rank_title || 'Estudiante de 1er Ciclo').slice(0, 64),
      receiver_id: params.targetUserId,
      team: 'B',
      status: 'PENDING',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    void sendAppNotification({
      recipientId: params.targetUserId,
      kind: 'MATCH_INVITE',
      title: `Reto ${params.mode} · ${params.legalBranch}`,
      body: `@${normalizeUsername(sender.username)} te retó al caso "${cleanInviteTitle}". Código: ${created.code}`,
      link: `/match/${created.matchId}`,
      actorUsername: normalizeUsername(sender.username),
    });
    return created.matchId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `invites/${inviteId}`);
  }
}

export async function respondMatchInvite(
  me: UserProfile,
  invite: MatchInviteItem,
  action: 'ACCEPT' | 'DECLINE'
): Promise<string | null> {
  const inviteRef = doc(db, 'invites', invite.invite_id);
  try {
    await updateDoc(inviteRef, {
      status: action === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED',
      updatedAt: serverTimestamp(),
    });
    if (action === 'ACCEPT') {
      return await joinMatchRoom(me, { matchId: invite.match_id });
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invites/${invite.invite_id}`);
  }
}

export function subscribeMatchRoom(
  matchId: string,
  onSync: (data: {
    match: MatchRoomState;
    caseData: CaseData | null;
    verdictData: VerdictData | null;
    participants: MatchParticipant[];
    messages: MatchMessage[];
    settings: GameSettings;
  }) => void,
  onError: (msg: string) => void
): () => void {
  let matchSnapData: Record<string, unknown> | null = null;
  let participantsList: MatchParticipant[] = [];
  let messagesList: MatchMessage[] = [];
  let settings: GameSettings = { ...DEFAULT_GAME_SETTINGS };
  const profileLastSeen = new Map<string, string>();

  const emit = () => {
    if (!matchSnapData) return;
    const d = matchSnapData;
    const caseRaw = d.case_data as Record<string, unknown> | undefined;
    const caseData: CaseData | null = caseRaw
      ? {
          titulo: String(caseRaw.titulo ?? ''),
          narracion_voz: String(caseRaw.narracion_voz ?? ''),
          contexto_hechos: String(caseRaw.contexto_hechos ?? ''),
          postura_a_favor: String(caseRaw.postura_a_favor ?? ''),
          postura_en_contra: String(caseRaw.postura_en_contra ?? ''),
          leyes_en_conflicto: Array.isArray(caseRaw.leyes_en_conflicto)
            ? (caseRaw.leyes_en_conflicto as unknown[]).map(String)
            : [],
        }
      : null;

    const verdictRaw = d.ai_verdict as Record<string, unknown> | null | undefined;
    const verdictData: VerdictData | null = verdictRaw
      ? {
          winner_team:
            verdictRaw.winner_team === 'A' || verdictRaw.winner_team === 'B'
              ? verdictRaw.winner_team
              : 'DRAW',
          score_a: Number(verdictRaw.score_a ?? 0),
          score_b: Number(verdictRaw.score_b ?? 0),
          resumen_fallo: String(verdictRaw.resumen_fallo ?? ''),
          fortalezas_a: String(verdictRaw.fortalezas_a ?? ''),
          fortalezas_b: String(verdictRaw.fortalezas_b ?? ''),
          fundamento_juridico: String(verdictRaw.fundamento_juridico ?? ''),
          mejor_argumento: String(verdictRaw.mejor_argumento ?? ''),
        }
      : null;

    const match: MatchRoomState = {
      id: matchId,
      code: String(d.code ?? ''),
      mode: d.mode === '2v2' ? '2v2' : '1v1',
      legal_branch: String(d.legal_branch ?? ''),
      case_title: String(d.case_title ?? ''),
      status: (String(d.status ?? 'WAITING') as MatchRoomState['status']),
      current_phase: Number(d.current_phase ?? 0),
      current_turn_team:
        d.current_turn_team === 'B' || d.current_turn_team === 'ALL'
          ? d.current_turn_team
          : 'A',
      turn_step: Number(d.turn_step ?? 0),
      phase_ends_at:
        typeof d.phase_ends_at === 'number' ? d.phase_ends_at : null,
      awaiting_turn_narration: Boolean(d.awaiting_turn_narration),
      narration_message_id: String(d.narration_message_id ?? ''),
      narration_speaker_name: String(d.narration_speaker_name ?? ''),
      narration_team:
        d.narration_team === 'A' ||
        d.narration_team === 'B' ||
        d.narration_team === 'JUDGE'
          ? d.narration_team
          : '',
      narration_text: String(d.narration_text ?? ''),
      narration_duration_sec: Number(d.narration_duration_sec ?? 0),
      winner_team:
        d.winner_team === 'A' || d.winner_team === 'B' || d.winner_team === 'DRAW'
          ? d.winner_team
          : null,
      judge_question: d.judge_question ? String(d.judge_question) : null,
      is_public: Boolean(d.is_public),
      match_kind:
        d.match_kind === 'RANDOM' || d.match_kind === 'EVENT' ? d.match_kind : 'STANDARD',
      event_id: d.event_id ? String(d.event_id) : undefined,
      event_round: typeof d.event_round === 'number' ? d.event_round : undefined,
      host_user_id: String(d.host_user_id ?? ''),
      created_at: tsToIso(d.createdAt),
    };

    const hydratedParticipants = participantsList.map((p) => {
      const freshSeen = profileLastSeen.get(p.user_id);
      return freshSeen ? { ...p, online: isUserOnline(freshSeen) } : p;
    });

    onSync({
      match,
      caseData,
      verdictData,
      participants: hydratedParticipants,
      messages: messagesList,
      settings,
    });
  };

  const unsubs: Array<() => void> = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'matches', matchId),
      (snap) => {
        if (!snap.exists()) {
          onError('La sala ya no existe.');
          return;
        }
        matchSnapData = snap.data();
        emit();
      },
      (err) => {
        onError('Sin acceso a la sala de juicio.');
        handleFirestoreError(err, OperationType.GET, `matches/${matchId}`);
      }
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'matches', matchId, 'participants'),
      (snap) => {
        participantsList = snap.docs.map((pDoc) => {
          const pd = pDoc.data();
          const lastSeen = tsToIso(pd.last_seen);
          return {
            id: pDoc.id,
            user_id: String(pd.uid ?? pDoc.id),
            team: pd.team === 'B' ? 'B' : 'A',
            role_label: String(pd.role_label ?? ''),
            skills_used: Number(pd.skills_used ?? 0),
            points_delta: Number(pd.points_delta ?? 0),
            points_applied: Boolean(pd.points_applied),
            username: String(pd.username ?? ''),
            points: Number(pd.points ?? 0),
            rank_title: String(pd.rank_title ?? ''),
            is_premium: Number(pd.is_premium ?? 0),
            online: isUserOnline(lastSeen),
          };
        });
        emit();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `matches/${matchId}/participants`)
    )
  );

  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'matches', matchId, 'messages'),
        orderBy('createdAt', 'asc'),
        limit(200)
      ),
      (snap) => {
        messagesList = snap.docs.map((mDoc) => {
          const md = mDoc.data();
          return {
            id: mDoc.id,
            match_id: matchId,
            user_id: String(md.user_id ?? ''),
            sender_name: String(md.sender_name ?? ''),
            team:
              md.team === 'B' || md.team === 'JUDGE' ? md.team : 'A',
            phase: Number(md.phase ?? 1),
            content: String(md.content ?? ''),
            was_cut_off: Number(md.was_cut_off ?? 0),
            created_at: tsToIso(md.createdAt),
          };
        });
        emit();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `matches/${matchId}/messages`)
    )
  );

  unsubs.push(
    onSnapshot(doc(db, 'settings', 'global'), (snap) => {
      settings = snap.exists() ? mapSettingsDoc(snap.data()) : { ...DEFAULT_GAME_SETTINGS };
      emit();
    })
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

export async function switchMatchTeam(
  matchId: string,
  uid: string,
  targetTeam: TeamSide
): Promise<void> {
  const matchRef = doc(db, 'matches', matchId);
  const snap = await getDoc(matchRef);
  if (!snap.exists()) throw new Error('Sala no encontrada.');
  const m = snap.data();
  if (m.status !== 'WAITING') throw new Error('No puedes cambiar de bando una vez iniciada la audiencia.');

  const maxPerTeam = m.mode === '2v2' ? 2 : 1;
  const teamA = (Array.isArray(m.team_a_ids) ? (m.team_a_ids as string[]) : []).filter((id) => id !== uid);
  const teamB = (Array.isArray(m.team_b_ids) ? (m.team_b_ids as string[]) : []).filter((id) => id !== uid);

  if (targetTeam === 'A') {
    if (teamA.length >= maxPerTeam) throw new Error('El Equipo A ya está completo.');
    teamA.push(uid);
  } else {
    if (teamB.length >= maxPerTeam) throw new Error('El Equipo B ya está completo.');
    teamB.push(uid);
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'matches', matchId, 'participants', uid), {
    team: targetTeam,
    role_label: targetTeam === 'A' ? 'Litigante (A Favor)' : 'Litigante (En Contra)',
    updatedAt: serverTimestamp(),
  });
  batch.update(matchRef, {
    team_a_ids: teamA,
    team_b_ids: teamB,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `matches/${matchId}`);
  }
}

export async function startMatchPhase1(matchId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'matches', matchId), {
      status: 'ACTIVE',
      current_phase: 1,
      current_turn_team: 'ALL',
      turn_step: 0,
      phase_ends_at: null,
      awaiting_turn_narration: false,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `matches/${matchId}`);
  }
}

export async function advancePhase1ToOpening(
  matchId: string,
  openingSec: number
): Promise<void> {
  try {
    await updateDoc(doc(db, 'matches', matchId), {
      current_phase: 2,
      current_turn_team: 'A',
      turn_step: 0,
      phase_ends_at: Date.now() + Math.max(20, openingSec) * 1000,
      awaiting_turn_narration: false,
      narration_message_id: '',
      narration_speaker_name: '',
      narration_team: '',
      narration_text: '',
      narration_duration_sec: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `matches/${matchId}`);
  }
}

export async function submitDebateArgument(params: {
  match: MatchRoomState;
  caseData: CaseData;
  sender: UserProfile;
  senderTeam: TeamSide;
  messages: MatchMessage[];
  settings: GameSettings;
  content: string;
  wasCutOff: boolean;
}): Promise<void> {
  const { match, caseData, sender, senderTeam, messages, settings, content, wasCutOff } = params;
  const trimmed = content.trim().slice(0, 3400);
  const finalBody =
    trimmed || (wasCutOff ? '[Tiempo agotado sin envío adicional]' : '');
  if (!finalBody) {
    throw new Error('Escribe o dicta tu argumento antes de enviarlo.');
  }

  const messageId = makeDocId('msg');
  const updatedMessagesForJudge = [
    ...messages,
    {
      id: messageId,
      match_id: match.id,
      user_id: sender.id,
      sender_name: `@${sender.username}`,
      team: senderTeam,
      phase: match.current_phase,
      content: finalBody,
      was_cut_off: wasCutOff ? 1 : 0,
      created_at: new Date().toISOString(),
    },
  ];

  // Check if next transition triggers Phase 4 Judge Flash Question
  const preliminary = resolveDebateSubmissionState({
    current_phase: match.current_phase,
    current_turn_team: match.current_turn_team,
    turn_step: match.turn_step,
    speakerName: `@${sender.username}`,
    speakerTeam: senderTeam,
    messageId,
    content: finalBody,
    wasCutOff,
    settings,
  });

  let judgeQuestion = '';
  if (!preliminary.finishedDebate && preliminary.current_phase === 4 && match.current_phase === 3) {
    try {
      const qRes = await apiRequest<{ question: string }>('/api/gemini/judge-question', {
        method: 'POST',
        body: JSON.stringify({
          caseData,
          messages: updatedMessagesForJudge.filter((m) => m.team === 'A' || m.team === 'B'),
          strictness: settings.judge_strictness,
        }),
      });
      judgeQuestion = String(qRes.question || '').trim().slice(0, 990);
    } catch {
      judgeQuestion =
        '¿Cuál es la prueba concreta que respalda lo que acaban de afirmar frente a los argumentos de la otra parte?';
    }
  }

  const transition = resolveDebateSubmissionState({
    current_phase: match.current_phase,
    current_turn_team: match.current_turn_team,
    turn_step: match.turn_step,
    speakerName: `@${sender.username}`,
    speakerTeam: senderTeam,
    messageId,
    content: finalBody,
    wasCutOff,
    judgeQuestion,
    settings,
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'matches', match.id, 'messages', messageId), {
    match_id: match.id,
    user_id: sender.id,
    sender_name: `@${sender.username}`,
    team: senderTeam,
    phase: match.current_phase,
    content: finalBody,
    was_cut_off: wasCutOff ? 1 : 0,
    createdAt: serverTimestamp(),
  });

  if (judgeQuestion) {
    const judgeMsgId = makeDocId('judge');
    batch.set(doc(db, 'matches', match.id, 'messages', judgeMsgId), {
      match_id: match.id,
      user_id: 'JUDGE_AI',
      sender_name: 'Juez Supremo IA',
      team: 'JUDGE',
      phase: 4,
      content: `PREGUNTA RELÁMPAGO DEL TRIBUNAL: ${judgeQuestion}`,
      was_cut_off: 0,
      createdAt: serverTimestamp(),
    });
  }

  const matchPatch: Record<string, unknown> = {
    status: transition.status,
    current_phase: transition.current_phase,
    current_turn_team: transition.current_turn_team,
    turn_step: transition.turn_step,
    phase_ends_at: transition.phase_ends_at,
    awaiting_turn_narration: transition.awaiting_turn_narration,
    narration_message_id: transition.narration_message_id,
    narration_speaker_name: transition.narration_speaker_name,
    narration_team: transition.narration_team,
    narration_text: transition.narration_text,
    narration_duration_sec: transition.narration_duration_sec,
    updatedAt: serverTimestamp(),
  };
  if (judgeQuestion) {
    matchPatch.judge_question = judgeQuestion;
  }

  batch.update(doc(db, 'matches', match.id), matchPatch);

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `matches/${match.id}`);
  }
}

export async function completeTurnNarration(
  matchId: string,
  durationSec: number
): Promise<void> {
  const unlocked = unlockTurnTimerAfterNarration(durationSec);
  try {
    await updateDoc(doc(db, 'matches', matchId), {
      awaiting_turn_narration: unlocked.awaiting_turn_narration,
      phase_ends_at: unlocked.phase_ends_at,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    // In 2v2 both receiving teammates may finish TTS simultaneously; ignore if already unlocked
    const freshSnap = await getDoc(doc(db, 'matches', matchId)).catch(() => null);
    if (freshSnap?.exists() && freshSnap.data().awaiting_turn_narration === false) {
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, `matches/${matchId}`);
  }
}

export async function applyTimeExtensionSkill(
  matchId: string,
  uid: string,
  currentEndsAt: number,
  currentSkillsUsed: number
): Promise<void> {
  if (currentSkillsUsed >= MAX_SKILLS_PER_DEBATE) {
    throw new Error(`Ya usaste tus ${MAX_SKILLS_PER_DEBATE} habilidades tácticas en esta audiencia.`);
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'matches', matchId), {
    phase_ends_at: Math.max(currentEndsAt, Date.now()) + 20_000,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'matches', matchId, 'participants', uid), {
    skills_used: currentSkillsUsed + 1,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `matches/${matchId}`);
  }
}

export async function runTacticalSkillAi(params: {
  matchId: string;
  uid: string;
  currentSkillsUsed: number;
  skillId: 'objection' | 'codes' | 'jurisprudence' | 'fallacy';
  caseData: CaseData;
  messages: MatchMessage[];
  userTeam: TeamSide;
}): Promise<{
  titulo_tactico: string;
  analisis: string;
  recomendacion: string;
  objecion_procede?: boolean;
}> {
  if (params.currentSkillsUsed >= MAX_SKILLS_PER_DEBATE) {
    throw new Error(`Ya usaste tus ${MAX_SKILLS_PER_DEBATE} habilidades tácticas en esta audiencia.`);
  }

  const res = await apiRequest<{
    result: {
      titulo_tactico: string;
      analisis: string;
      recomendacion: string;
      objecion_procede?: boolean;
    };
  }>('/api/gemini/skill', {
    method: 'POST',
    body: JSON.stringify({
      skillId: params.skillId,
      caseData: params.caseData,
      messages: params.messages.filter((m) => m.team === 'A' || m.team === 'B'),
      userTeam: params.userTeam,
    }),
  });

  try {
    await updateDoc(doc(db, 'matches', params.matchId, 'participants', params.uid), {
      skills_used: params.currentSkillsUsed + 1,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `matches/${params.matchId}/participants/${params.uid}`
    );
  }

  return res.result;
}

export async function finalizeDeliberatingMatch(params: {
  matchId: string;
  caseData: CaseData;
  messages: MatchMessage[];
  participants: MatchParticipant[];
  settings: GameSettings;
}): Promise<void> {
  const { matchId, caseData, messages, participants, settings } = params;
  const debateMsgs = messages.filter((m) => m.team === 'A' || m.team === 'B');
  const { verdict } = await apiRequest<{ verdict: VerdictData }>('/api/gemini/verdict', {
    method: 'POST',
    body: JSON.stringify({
      caseData,
      messages: debateMsgs,
      strictness: settings.judge_strictness,
    }),
  });

  const batch = writeBatch(db);
  batch.update(doc(db, 'matches', matchId), {
    status: 'FINISHED',
    current_phase: 6,
    current_turn_team: 'ALL',
    phase_ends_at: null,
    awaiting_turn_narration: false,
    winner_team: verdict.winner_team,
    ai_verdict: verdict,
    updatedAt: serverTimestamp(),
  });

  for (const p of participants) {
    const delta =
      verdict.winner_team === 'DRAW'
        ? 5
        : verdict.winner_team === p.team
        ? settings.points_win
        : settings.points_loss;
    batch.update(doc(db, 'matches', matchId, 'participants', p.user_id), {
      points_delta: delta,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    // In 2v2, multiple clients can hit DELIBERATING simultaneously; ignore if already FINISHED
    const freshSnap = await getDoc(doc(db, 'matches', matchId)).catch(() => null);
    if (freshSnap?.exists() && freshSnap.data().status === 'FINISHED') {
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, `matches/${matchId}`);
  }
}

export async function claimMyMatchPoints(
  matchId: string,
  user: UserProfile,
  myParticipant: MatchParticipant
): Promise<UserProfile> {
  if (myParticipant.points_applied) return user;
  const updated = applyPointsDelta(user.points, myParticipant.points_delta);

  const batch = writeBatch(db);
  batch.update(doc(db, 'matches', matchId, 'participants', user.id), {
    points_applied: true,
    points_delta: myParticipant.points_delta,
    points: updated.points,
    rank_title: updated.rankTitle,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'users', user.id), {
    points: updated.points,
    rank_title: updated.rankTitle,
    last_claimed_match_id: matchId,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'public_profiles', user.id), {
    points: updated.points,
    rank_title: updated.rankTitle,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return {
      ...user,
      points: updated.points,
      rank_title: updated.rankTitle,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${user.id}`);
  }
}

// ---------- IMMEDIATE REAL-TIME NOTIFICATIONS ----------

export function subscribeNotifications(
  recipientId: string,
  onData: (items: AppNotification[]) => void
): () => void {
  const q = query(
    collection(db, 'notifications'),
    where('recipient_id', '==', recipientId),
    limit(35)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: AppNotification[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            recipient_id: String(data.recipient_id ?? recipientId),
            kind: String(data.kind ?? 'FRIEND_REQUEST') as NotificationKind,
            title: String(data.title ?? ''),
            body: String(data.body ?? ''),
            link: String(data.link ?? '/'),
            read: Boolean(data.read),
            actor_username: String(data.actor_username ?? ''),
            created_at: tsToIso(data.createdAt),
          };
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      onData(list);
    },
    () => {
      // Ignore transient listener error
    }
  );
}

export async function markNotificationRead(notifId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notifId), { read: true });
  } catch {
    // Ignore non-critical read mark failures
  }
}

export async function markAllNotificationsRead(items: AppNotification[]): Promise<void> {
  const unread = items.filter((n) => !n.read).slice(0, 30);
  if (unread.length === 0) return;
  try {
    const batch = writeBatch(db);
    unread.forEach((n) => {
      batch.update(doc(db, 'notifications', n.id), { read: true });
    });
    await batch.commit();
  } catch {
    // Ignore non-critical bulk read mark failures
  }
}

// ---------- RANDOM MATCHMAKING (1v1 & 2v2) ----------

function mapTicketDoc(uid: string, d: Record<string, unknown>): MatchmakingTicket {
  return {
    uid,
    username: String(d.username ?? ''),
    rank_title: String(d.rank_title ?? ''),
    points: Number(d.points ?? 0),
    is_premium: Number(d.is_premium ?? 0),
    mode: d.mode === '2v2' ? '2v2' : '1v1',
    legal_branch: String(d.legal_branch ?? 'Aleatoria'),
    status:
      d.status === 'MATCHED' || d.status === 'CANCELLED' ? d.status : 'WAITING',
    match_id: String(d.match_id ?? ''),
    match_code: String(d.match_code ?? ''),
    created_at: tsToIso(d.createdAt),
    updated_at: tsToIso(d.updatedAt),
  };
}

export function subscribeMyMatchmakingTicket(
  uid: string,
  onTicket: (ticket: MatchmakingTicket | null) => void
): () => void {
  return onSnapshot(
    doc(db, 'matchmaking_queue', uid),
    (snap) => {
      if (!snap.exists()) {
        onTicket(null);
        return;
      }
      onTicket(mapTicketDoc(uid, snap.data()));
    },
    () => {
      // Ignore transient error
    }
  );
}

export function subscribeWaitingQueueCounts(
  onCounts: (counts: { total1v1: number; total2v2: number }) => void
): () => void {
  return onSnapshot(
    query(collection(db, 'matchmaking_queue'), where('status', '==', 'WAITING'), limit(35)),
    (snap) => {
      const now = Date.now();
      let total1v1 = 0;
      let total2v2 = 0;
      for (const d of snap.docs) {
        const data = d.data();
        const updatedMs = Date.parse(tsToIso(data.updatedAt)) || 0;
        if (now - updatedMs > 90_000) continue;
        if (data.mode === '2v2') total2v2++;
        else total1v1++;
      }
      onCounts({ total1v1, total2v2 });
    },
    () => {
      onCounts({ total1v1: 0, total2v2: 0 });
    }
  );
}

export async function heartbeatMatchmakingTicket(uid: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'matchmaking_queue', uid), {
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore transient heartbeat errors
  }
}

export async function cancelRandomMatchmaking(uid: string): Promise<void> {
  const ref = doc(db, 'matchmaking_queue', uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists() && snap.data().status === 'WAITING') {
      await updateDoc(ref, {
        status: 'CANCELLED',
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Ignore cancel failure
  }
}

export async function enterRandomMatchmaking(
  me: UserProfile,
  params: { mode: MatchMode; legalBranch: string }
): Promise<{ matchedMatchId?: string }> {
  const myHandle = normalizeUsername(me.username) || 'litigante';
  const myBranch = params.legalBranch || 'Aleatoria';
  const queueRef = doc(db, 'matchmaking_queue', me.id);

  // Register or refresh my waiting ticket
  const existing = await getDoc(queueRef).catch(() => null);
  if (existing && existing.exists()) {
    await updateDoc(queueRef, {
      username: myHandle,
      rank_title: (me.rank_title || 'Estudiante de 1er Ciclo').slice(0, 64),
      points: Math.max(0, Math.floor(me.points)),
      is_premium: me.is_premium ? 1 : 0,
      mode: params.mode,
      legal_branch: myBranch,
      status: 'WAITING',
      match_id: '',
      match_code: '',
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(queueRef, {
      uid: me.id,
      username: myHandle,
      rank_title: (me.rank_title || 'Estudiante de 1er Ciclo').slice(0, 64),
      points: Math.max(0, Math.floor(me.points)),
      is_premium: me.is_premium ? 1 : 0,
      mode: params.mode,
      legal_branch: myBranch,
      status: 'WAITING',
      match_id: '',
      match_code: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Scan waiting queue for compatible opponents/teammates
  const waitingSnap = await getDocs(
    query(collection(db, 'matchmaking_queue'), where('status', '==', 'WAITING'), limit(35))
  );
  const nowMs = Date.now();
  const candidates = waitingSnap.docs.map((d) => {
    const data = d.data();
    return {
      uid: String(data.uid ?? d.id),
      username: String(data.username ?? ''),
      mode: (data.mode === '2v2' ? '2v2' : '1v1') as MatchMode,
      legal_branch: String(data.legal_branch ?? 'Aleatoria'),
      status: String(data.status ?? 'WAITING'),
      updatedAtMs: Date.parse(tsToIso(data.updatedAt)) || nowMs,
    };
  });

  const group = selectRandomMatchGroup(
    {
      uid: me.id,
      username: myHandle,
      mode: params.mode,
      legal_branch: myBranch,
      status: 'WAITING',
      updatedAtMs: nowMs,
    },
    candidates,
    nowMs
  );

  if (!group) {
    return {};
  }

  const chosenBranch = resolveMatchedBranch(
    [{ legal_branch: myBranch }, ...group],
    Math.floor(nowMs / 1000)
  );

  const created = await createMatchRoom(me, {
    mode: params.mode,
    legalBranch: chosenBranch,
    isPublic: false,
    matchKind: 'RANDOM',
  });

  // Update all matched tickets & notify peers immediately
  const batch = writeBatch(db);
  batch.update(queueRef, {
    status: 'MATCHED',
    match_id: created.matchId,
    match_code: created.code,
    updatedAt: serverTimestamp(),
  });
  for (const peer of group) {
    batch.update(doc(db, 'matchmaking_queue', peer.uid), {
      status: 'MATCHED',
      match_id: created.matchId,
      match_code: created.code,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch {
    // Another peer may have matched first; still clean up or fall back
  }

  for (const peer of group) {
    void sendAppNotification({
      recipientId: peer.uid,
      kind: 'RANDOM_MATCH_FOUND',
      title: `¡Oponente Aleatorio Encontrado! (${params.mode})`,
      body: `Sala ${created.code} lista en ${chosenBranch}: "${created.caseData.titulo}".`,
      link: `/match/${created.matchId}`,
      actorUsername: myHandle,
    });
  }

  return { matchedMatchId: created.matchId };
}

// ---------- SPECIAL EVENTS & AI STRATEGIC TOURNAMENTS ----------

function mapCaseDataRaw(raw: unknown): CaseData {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    titulo: String(c.titulo ?? 'Caso Especial del Tribunal'),
    narracion_voz: String(c.narracion_voz ?? ''),
    contexto_hechos: String(c.contexto_hechos ?? ''),
    postura_a_favor: String(c.postura_a_favor ?? ''),
    postura_en_contra: String(c.postura_en_contra ?? ''),
    leyes_en_conflicto: Array.isArray(c.leyes_en_conflicto)
      ? (c.leyes_en_conflicto as unknown[]).map(String)
      : ['Constitución Política del Perú'],
  };
}

function mapSpecialEventDoc(id: string, d: Record<string, unknown>): SpecialEvent {
  return {
    id,
    title: String(d.title ?? ''),
    description: String(d.description ?? ''),
    legal_branch: String(d.legal_branch ?? 'Constitucional'),
    complexity:
      d.complexity === 'ALTO IMPACTO' || d.complexity === 'CRISIS CONSTITUCIONAL'
        ? d.complexity
        : 'SUPREMO',
    prize_description: String(d.prize_description ?? ''),
    case_data: mapCaseDataRaw(d.case_data),
    is_active: Boolean(d.is_active),
    status:
      d.status === 'IN_PROGRESS' ||
      d.status === 'FINISHED' ||
      d.status === 'CANCELLED'
        ? d.status
        : 'REGISTRATION',
    cancel_reason: String(d.cancel_reason ?? ''),
    current_round: Number(d.current_round ?? 0),
    champion_uid: String(d.champion_uid ?? ''),
    champion_username: String(d.champion_username ?? ''),
    ai_strategy_note: String(d.ai_strategy_note ?? ''),
    created_by: String(d.created_by ?? ''),
    created_at: tsToIso(d.createdAt),
    updated_at: tsToIso(d.updatedAt),
  };
}

export function subscribeSpecialEvents(
  includeInactive: boolean,
  onEvents: (events: SpecialEvent[]) => void
): () => void {
  const q = includeInactive
    ? query(collection(db, 'special_events'), limit(30))
    : query(collection(db, 'special_events'), where('is_active', '==', true), limit(20));

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapSpecialEventDoc(d.id, d.data()))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      onEvents(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'special_events');
    }
  );
}

export function subscribeEventDetails(
  eventId: string,
  onData: (details: {
    registrations: EventRegistration[];
    brackets: EventBracketMatch[];
  }) => void
): () => void {
  let registrations: EventRegistration[] = [];
  let brackets: EventBracketMatch[] = [];

  const emit = () => onData({ registrations, brackets });

  const unsubRegs = onSnapshot(
    collection(db, 'special_events', eventId, 'registrations'),
    (snap) => {
      registrations = snap.docs
        .map((d) => {
          const r = d.data();
          return {
            uid: String(r.uid ?? d.id),
            username: String(r.username ?? ''),
            rank_title: String(r.rank_title ?? ''),
            points: Number(r.points ?? 0),
            status: (String(r.status ?? 'PENDING') as EventRegistration['status']),
            note: String(r.note ?? ''),
            requested_at: tsToIso(r.requestedAt),
            updated_at: tsToIso(r.updatedAt),
          };
        })
        .sort((a, b) => b.points - a.points);
      emit();
    },
    () => {}
  );

  const unsubBrackets = onSnapshot(
    collection(db, 'special_events', eventId, 'brackets'),
    (snap) => {
      brackets = snap.docs
        .map((d) => {
          const b = d.data();
          return {
            id: String(b.id ?? d.id),
            event_id: String(b.event_id ?? eventId),
            round: Number(b.round ?? 1),
            slot: Number(b.slot ?? 1),
            round_label: String(b.round_label ?? 'Ronda 1'),
            match_id: String(b.match_id ?? ''),
            match_code: String(b.match_code ?? ''),
            player_a_uid: String(b.player_a_uid ?? ''),
            player_a_username: String(b.player_a_username ?? ''),
            player_b_uid: String(b.player_b_uid ?? ''),
            player_b_username: String(b.player_b_username ?? ''),
            winner_uid: String(b.winner_uid ?? ''),
            winner_username: String(b.winner_username ?? ''),
            status: (String(b.status ?? 'READY') as EventBracketMatch['status']),
            strategy_reason: String(b.strategy_reason ?? ''),
            updated_at: tsToIso(b.updatedAt),
          };
        })
        .sort((a, b) => (a.round !== b.round ? a.round - b.round : a.slot - b.slot));
      emit();
    },
    () => {}
  );

  return () => {
    unsubRegs();
    unsubBrackets();
  };
}

export async function adminCreateOrUpdateSpecialEvent(
  adminUser: UserProfile,
  params: {
    eventId?: string;
    title: string;
    description: string;
    legalBranch: LegalBranch;
    complexity: SpecialEventComplexity;
    prizeDescription: string;
    isActive: boolean;
    generateNewCase: boolean;
    existingCaseData?: CaseData;
  }
): Promise<SpecialEvent> {
  const cleanTitle = params.title.trim().slice(0, 180);
  if (cleanTitle.length < 3) {
    throw new Error('El título del evento especial debe tener al menos 3 caracteres.');
  }
  const cleanDesc = params.description.trim().slice(0, 1200) || cleanTitle;
  const cleanPrize = params.prizeDescription.trim().slice(0, 500);
  if (cleanPrize.length < 3) {
    throw new Error('Describe el premio para el ganador del evento especial.');
  }

  let caseData = params.existingCaseData;
  if (!caseData || params.generateNewCase) {
    const res = await apiRequest<{ caseData: CaseData }>('/api/gemini/special-case', {
      method: 'POST',
      body: JSON.stringify({
        legalBranch: params.legalBranch,
        eventTitle: cleanTitle,
        complexity: params.complexity,
        recentTitles: [],
        seed: Date.now(),
      }),
    });
    caseData = res.caseData;
  }

  const sanitizedCase = {
    titulo: String(caseData.titulo ?? cleanTitle).trim().slice(0, 290),
    narracion_voz: String(caseData.narracion_voz ?? '').slice(0, 1950),
    contexto_hechos: String(caseData.contexto_hechos ?? '').slice(0, 2950),
    postura_a_favor: String(caseData.postura_a_favor ?? '').slice(0, 1950),
    postura_en_contra: String(caseData.postura_en_contra ?? '').slice(0, 1950),
    leyes_en_conflicto:
      Array.isArray(caseData.leyes_en_conflicto) && caseData.leyes_en_conflicto.length > 0
        ? caseData.leyes_en_conflicto.slice(0, 8).map((l) => String(l).slice(0, 190))
        : ['Constitución Política del Perú'],
  };

  const eventId = params.eventId || makeDocId('evt');
  const ref = doc(db, 'special_events', eventId);

  if (params.eventId) {
    await updateDoc(ref, {
      title: cleanTitle,
      description: cleanDesc,
      legal_branch: params.legalBranch,
      complexity: params.complexity,
      prize_description: cleanPrize,
      case_data: sanitizedCase,
      is_active: params.isActive,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      id: eventId,
      title: cleanTitle,
      description: cleanDesc,
      legal_branch: params.legalBranch,
      complexity: params.complexity,
      prize_description: cleanPrize,
      case_data: sanitizedCase,
      is_active: params.isActive,
      status: 'REGISTRATION',
      current_round: 0,
      champion_uid: '',
      champion_username: '',
      ai_strategy_note: '',
      created_by: adminUser.id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const saved = await getDoc(ref);
  return mapSpecialEventDoc(eventId, saved.data() ?? {});
}

export async function adminToggleSpecialEventActive(
  eventId: string,
  isActive: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'special_events', eventId), {
      is_active: isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `special_events/${eventId}`);
  }
}

export async function adminDeleteSpecialEvent(eventId: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    const [regsSnap, brSnap] = await Promise.all([
      getDocs(collection(db, 'special_events', eventId, 'registrations')),
      getDocs(collection(db, 'special_events', eventId, 'brackets')),
    ]);
    regsSnap.docs.forEach((d) => batch.delete(d.ref));
    brSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'special_events', eventId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `special_events/${eventId}`);
  }
}

export async function requestEventParticipation(
  me: UserProfile,
  eventId: string,
  eventTitle: string,
  note = 'Solicitud enviada vía WhatsApp'
): Promise<void> {
  const handle = normalizeUsername(me.username) || 'litigante';
  const regRef = doc(db, 'special_events', eventId, 'registrations', me.id);
  const existing = await getDoc(regRef).catch(() => null);

  if (existing && existing.exists()) {
    const st = String(existing.data().status ?? '');
    if (st === 'APPROVED' || st === 'CHAMPION') return;
    if (st === 'REJECTED') {
      await updateDoc(regRef, {
        status: 'PENDING',
        note: note.slice(0, 290),
        updatedAt: serverTimestamp(),
      });
    } else {
      return;
    }
  } else {
    await setDoc(regRef, {
      uid: me.id,
      username: handle,
      rank_title: (me.rank_title || 'Estudiante de 1er Ciclo').slice(0, 64),
      points: Math.max(0, Math.floor(me.points)),
      status: 'PENDING',
      note: note.slice(0, 290),
      requestedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  void sendAppNotification({
    recipientId: 'ADMIN',
    kind: 'EVENT_NEW_ENROLLMENT',
    title: 'Nueva inscripción en Evento Especial',
    body: `@${handle} solicitó participar en "${eventTitle}". Aprueba su acceso cuando confirme por WhatsApp.`,
    link: '/admin',
    actorUsername: handle,
  });
}

export async function adminSetEventRegistrationStatus(
  event: SpecialEvent,
  reg: Pick<EventRegistration, 'uid' | 'username'>,
  status: 'APPROVED' | 'REJECTED'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'special_events', event.id, 'registrations', reg.uid), {
      status,
      updatedAt: serverTimestamp(),
    });
    if (status === 'APPROVED') {
      void sendAppNotification({
        recipientId: reg.uid,
        kind: 'EVENT_APPROVED',
        title: `¡Acceso Aprobado: ${event.title}!`,
        body: `Ya estás habilitado para competir por eliminación en "${event.title}". Prepárate para tu cruce estratégico IA.`,
        link: '/events',
        actorUsername: reg.username,
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `special_events/${event.id}/registrations/${reg.uid}`
    );
  }
}

export async function adminGrantEventAccessByUsername(
  event: SpecialEvent,
  rawUsername: string
): Promise<void> {
  const handle = normalizeUsername(rawUsername);
  if (!handle) {
    throw new Error('Ingresa un @usuario válido.');
  }
  const claimSnap = await getDoc(doc(db, 'usernames', handle));
  if (!claimSnap.exists()) {
    throw new Error(`No existe ningún litigante registrado con @${handle}.`);
  }
  const targetUid = String(claimSnap.data().uid ?? '');
  const pubSnap = await getDoc(doc(db, 'public_profiles', targetUid));
  if (!pubSnap.exists()) {
    throw new Error(`No se encontró el perfil público de @${handle}.`);
  }
  const pub = pubSnap.data();
  const regRef = doc(db, 'special_events', event.id, 'registrations', targetUid);
  const existing = await getDoc(regRef);
  if (existing.exists()) {
    await updateDoc(regRef, {
      status: 'APPROVED',
      note: 'Acceso otorgado directamente por Administración',
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(regRef, {
      uid: targetUid,
      username: handle,
      rank_title: String(pub.rank_title ?? 'Estudiante de 1er Ciclo').slice(0, 64),
      points: Math.max(0, Math.floor(Number(pub.points ?? 0))),
      status: 'APPROVED',
      note: 'Acceso otorgado directamente por Administración',
      requestedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  void sendAppNotification({
    recipientId: targetUid,
    kind: 'EVENT_APPROVED',
    title: `¡Acceso Aprobado: ${event.title}!`,
    body: `El Administrador te concedió acceso al torneo especial "${event.title}".`,
    link: '/events',
    actorUsername: handle,
  });
}

export async function adminGenerateAiStrategicRound(
  event: SpecialEvent,
  round: number,
  eligiblePlayers: Array<{ uid: string; username: string; rank_title: string; points: number }>
): Promise<void> {
  if (eligiblePlayers.length < 2) {
    throw new Error('Se necesitan al menos 2 participantes habilitados para generar cruces.');
  }

  const { bracket } = await apiRequest<{
    bracket: {
      ai_strategy_note: string;
      bye_uid: string;
      pairings: Array<{ player_a_uid: string; player_b_uid: string; strategy_reason: string }>;
    };
  }>('/api/gemini/tournament-bracket', {
    method: 'POST',
    body: JSON.stringify({
      eventTitle: event.title,
      legalBranch: event.legal_branch,
      round,
      players: eligiblePlayers,
    }),
  });

  const playerMap = new Map(eligiblePlayers.map((p) => [p.uid, p]));
  const totalSlots = bracket.pairings.length + (bracket.bye_uid ? 1 : 0);
  const roundLabel = getTournamentRoundLabel(round, totalSlots);

  const batch = writeBatch(db);
  const matchNotifications: Array<{ uid: string; opponent: string; matchId: string; code: string }> = [];

  for (let i = 0; i < bracket.pairings.length; i++) {
    const pair = bracket.pairings[i];
    const pA = playerMap.get(pair.player_a_uid);
    const pB = playerMap.get(pair.player_b_uid);
    if (!pA || !pB) continue;

    const matchId = makeDocId('evtmatch');
    const code = generateRoomCode();
    const caseTitle = String(event.case_data.titulo || event.title).slice(0, 240);
    const handleA = normalizeUsername(pA.username) || 'litigante_a';
    const handleB = normalizeUsername(pB.username) || 'litigante_b';

    batch.set(doc(db, 'matches', matchId), {
      code,
      mode: '1v1',
      legal_branch: event.legal_branch,
      case_title: caseTitle,
      case_data: {
        titulo: caseTitle,
        narracion_voz: String(event.case_data.narracion_voz ?? '').slice(0, 1950),
        contexto_hechos: String(event.case_data.contexto_hechos ?? '').slice(0, 2950),
        postura_a_favor: String(event.case_data.postura_a_favor ?? '').slice(0, 1950),
        postura_en_contra: String(event.case_data.postura_en_contra ?? '').slice(0, 1950),
        leyes_en_conflicto:
          event.case_data.leyes_en_conflicto.length > 0
            ? event.case_data.leyes_en_conflicto.slice(0, 8).map((l) => l.slice(0, 190))
            : ['Constitución Política del Perú'],
      },
      status: 'WAITING',
      current_phase: 0,
      current_turn_team: 'A',
      turn_step: 0,
      phase_ends_at: null,
      awaiting_turn_narration: false,
      narration_message_id: '',
      narration_speaker_name: '',
      narration_team: '',
      narration_text: '',
      narration_duration_sec: 0,
      winner_team: '',
      ai_verdict: null,
      judge_question: '',
      is_public: false,
      match_kind: 'EVENT',
      event_id: event.id,
      event_round: round,
      host_user_id: pA.uid,
      host_username: handleA,
      host_rank: (pA.rank_title || 'Estudiante de 1er Ciclo').slice(0, 64),
      host_points: Math.max(0, Math.floor(pA.points)),
      participant_ids: [pA.uid, pB.uid],
      team_a_ids: [pA.uid],
      team_b_ids: [pB.uid],
      participant_count: 2,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'matches', matchId, 'participants', pA.uid), {
      uid: pA.uid,
      match_id: matchId,
      username: handleA,
      team: 'A',
      role_label: 'Contendiente Evento (A Favor)',
      skills_used: 0,
      points_delta: 0,
      points_applied: false,
      points: Math.max(0, Math.floor(pA.points)),
      rank_title: pA.rank_title,
      is_premium: 1,
      last_seen: serverTimestamp(),
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'matches', matchId, 'participants', pB.uid), {
      uid: pB.uid,
      match_id: matchId,
      username: handleB,
      team: 'B',
      role_label: 'Contendiente Evento (En Contra)',
      skills_used: 0,
      points_delta: 0,
      points_applied: false,
      points: Math.max(0, Math.floor(pB.points)),
      rank_title: pB.rank_title,
      is_premium: 1,
      last_seen: serverTimestamp(),
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'room_codes', code), {
      match_id: matchId,
      host_user_id: pA.uid,
      createdAt: serverTimestamp(),
    });

    const bracketId = makeDocId(`br_r${round}_s${i + 1}`);
    batch.set(doc(db, 'special_events', event.id, 'brackets', bracketId), {
      id: bracketId,
      event_id: event.id,
      round,
      slot: i + 1,
      round_label: roundLabel,
      match_id: matchId,
      match_code: code,
      player_a_uid: pA.uid,
      player_a_username: handleA,
      player_b_uid: pB.uid,
      player_b_username: handleB,
      winner_uid: '',
      winner_username: '',
      status: 'READY',
      strategy_reason: pair.strategy_reason.slice(0, 480),
      updatedAt: serverTimestamp(),
    });

    matchNotifications.push(
      { uid: pA.uid, opponent: handleB, matchId, code },
      { uid: pB.uid, opponent: handleA, matchId, code }
    );
  }

  if (bracket.bye_uid) {
    const byePlayer = playerMap.get(bracket.bye_uid);
    if (byePlayer) {
      const byeId = makeDocId(`br_r${round}_bye`);
      const byeHandle = normalizeUsername(byePlayer.username) || 'litigante';
      batch.set(doc(db, 'special_events', event.id, 'brackets', byeId), {
        id: byeId,
        event_id: event.id,
        round,
        slot: bracket.pairings.length + 1,
        round_label: roundLabel,
        match_id: '',
        match_code: '',
        player_a_uid: byePlayer.uid,
        player_a_username: byeHandle,
        player_b_uid: '',
        player_b_username: 'PASE DIRECTO',
        winner_uid: byePlayer.uid,
        winner_username: byeHandle,
        status: 'BYE',
        strategy_reason: 'Pase directo estratégico asignado por número impar de competidores.',
        updatedAt: serverTimestamp(),
      });
    }
  }

  batch.update(doc(db, 'special_events', event.id), {
    status: 'IN_PROGRESS',
    current_round: round,
    ai_strategy_note: bracket.ai_strategy_note.slice(0, 950),
    updatedAt: serverTimestamp(),
  });

  await batch.commit();

  for (const n of matchNotifications) {
    void sendAppNotification({
      recipientId: n.uid,
      kind: 'EVENT_MATCH_READY',
      title: `${roundLabel}: ${event.title}`,
      body: `La IA te emparejó contra @${n.opponent}. Ingresa a tu sala (${n.code}) desde Eventos Especiales.`,
      link: `/match/${n.matchId}`,
      actorUsername: n.opponent,
    });
  }
}

export async function syncEventBracketFromFinishedMatch(params: {
  eventId: string;
  matchId: string;
  winnerTeam: 'A' | 'B' | 'DRAW' | null;
  verdictData: VerdictData | null;
}): Promise<void> {
  try {
    const brSnap = await getDocs(
      query(
        collection(db, 'special_events', params.eventId, 'brackets'),
        where('match_id', '==', params.matchId),
        limit(2)
      )
    );
    if (brSnap.empty) return;
    const brDoc = brSnap.docs[0];
    const b = brDoc.data();
    if (b.status === 'FINISHED') return;

    let winnerSide: 'A' | 'B' = 'A';
    if (params.winnerTeam === 'B') {
      winnerSide = 'B';
    } else if (params.winnerTeam === 'DRAW' && params.verdictData) {
      winnerSide = params.verdictData.score_b > params.verdictData.score_a ? 'B' : 'A';
    }

    const winnerUid = String(winnerSide === 'A' ? b.player_a_uid : b.player_b_uid);
    const winnerUsername = String(
      winnerSide === 'A' ? b.player_a_username : b.player_b_username
    );

    await updateDoc(brDoc.ref, {
      winner_uid: winnerUid,
      winner_username: winnerUsername,
      status: 'FINISHED',
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking sync; admin can also sync manually from dashboard
  }
}

export async function adminSyncAndAdvanceOrCrownEvent(
  event: SpecialEvent,
  brackets: EventBracketMatch[],
  registrations: EventRegistration[]
): Promise<{ action: 'SYNCED' | 'ADVANCED' | 'CROWNED' | 'WAITING'; message: string }> {
  const currentRound = Math.max(1, event.current_round);
  const roundBrackets = brackets.filter((b) => b.round === currentRound);
  if (roundBrackets.length === 0) {
    throw new Error('Aún no hay llaves generadas para la ronda actual.');
  }

  let syncedCount = 0;
  const regMap = new Map(registrations.map((r) => [r.uid, r]));

  // Pull any finished matches into READY bracket nodes
  const updatedRoundBrackets = [...roundBrackets];
  for (let i = 0; i < updatedRoundBrackets.length; i++) {
    const b = updatedRoundBrackets[i];
    if (b.status === 'READY' && b.match_id) {
      const mSnap = await getDoc(doc(db, 'matches', b.match_id));
      if (mSnap.exists() && mSnap.data().status === 'FINISHED') {
        const md = mSnap.data();
        const verdict = md.ai_verdict as VerdictData | undefined;
        let winSide: 'A' | 'B' = 'A';
        if (md.winner_team === 'B') winSide = 'B';
        else if (md.winner_team === 'DRAW' && verdict && verdict.score_b > verdict.score_a) {
          winSide = 'B';
        }
        const winnerUid = winSide === 'A' ? b.player_a_uid : b.player_b_uid;
        const winnerUsername = winSide === 'A' ? b.player_a_username : b.player_b_username;
        const loserUid = winSide === 'A' ? b.player_b_uid : b.player_a_uid;

        const batch = writeBatch(db);
        batch.update(doc(db, 'special_events', event.id, 'brackets', b.id), {
          winner_uid: winnerUid,
          winner_username: winnerUsername,
          status: 'FINISHED',
          updatedAt: serverTimestamp(),
        });
        if (loserUid && regMap.has(loserUid)) {
          batch.update(doc(db, 'special_events', event.id, 'registrations', loserUid), {
            status: 'ELIMINATED',
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        updatedRoundBrackets[i] = {
          ...b,
          winner_uid: winnerUid,
          winner_username: winnerUsername,
          status: 'FINISHED',
        };
        syncedCount++;
      }
    } else if (b.status === 'FINISHED' && b.winner_uid) {
      const loserUid = b.winner_uid === b.player_a_uid ? b.player_b_uid : b.player_a_uid;
      if (loserUid && regMap.get(loserUid)?.status === 'APPROVED') {
        await updateDoc(doc(db, 'special_events', event.id, 'registrations', loserUid), {
          status: 'ELIMINATED',
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  const pendingMatches = updatedRoundBrackets.filter((b) => b.status === 'READY');
  if (pendingMatches.length > 0) {
    return {
      action: syncedCount > 0 ? 'SYNCED' : 'WAITING',
      message:
        syncedCount > 0
          ? `Se sincronizaron ${syncedCount} duelos. Aún faltan ${pendingMatches.length} duelos de esta ronda por terminar.`
          : `Aún hay ${pendingMatches.length} duelo(s) en curso en la Ronda ${currentRound}.`,
    };
  }

  // All matches in current round are FINISHED or BYE -> collect survivors
  const survivors = updatedRoundBrackets
    .filter((b) => Boolean(b.winner_uid))
    .map((b) => {
      const r = regMap.get(b.winner_uid);
      return {
        uid: b.winner_uid,
        username: b.winner_username || r?.username || 'litigante',
        rank_title: r?.rank_title || 'Estudiante de 1er Ciclo',
        points: r?.points ?? 0,
      };
    });

  if (survivors.length === 1) {
    const champ = survivors[0];
    const batch = writeBatch(db);
    batch.update(doc(db, 'special_events', event.id), {
      status: 'FINISHED',
      champion_uid: champ.uid,
      champion_username: champ.username,
      updatedAt: serverTimestamp(),
    });
    if (regMap.has(champ.uid)) {
      batch.update(doc(db, 'special_events', event.id, 'registrations', champ.uid), {
        status: 'CHAMPION',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    void sendAppNotification({
      recipientId: champ.uid,
      kind: 'EVENT_CHAMPION',
      title: `¡Campeón de ${event.title}!`,
      body: `Ganaste la Gran Final por eliminación. Premio asignado: ${event.prize_description}.`,
      link: '/events',
      actorUsername: champ.username,
    });

    return {
      action: 'CROWNED',
      message: `¡@${champ.username} ha sido coronado Campeón del evento "${event.title}"!`,
    };
  }

  if (survivors.length >= 2) {
    await adminGenerateAiStrategicRound(event, currentRound + 1, survivors);
    return {
      action: 'ADVANCED',
      message: `Ronda ${currentRound + 1} generada estratégicamente por la IA con ${survivors.length} clasificados.`,
    };
  }

  return { action: 'WAITING', message: 'No se encontraron clasificados para avanzar.' };
}

export async function requestAdminAnalyticsInsight(
  analytics: AdminPlatformAnalytics
): Promise<AdminAnalyticsInsight> {
  const { insight } = await apiRequest<{ insight: AdminAnalyticsInsight }>(
    '/api/gemini/admin-analytics',
    {
      method: 'POST',
      body: JSON.stringify({ analytics }),
    }
  );
  return insight;
}

// ---------- ROOM & EMERGENCY EVENT CANCELLATIONS ----------

export async function cancelMatchRoom(
  matchId: string,
  actor: UserProfile
): Promise<void> {
  const matchRef = doc(db, 'matches', matchId);
  const matchSnap = await getDoc(matchRef);
  if (!matchSnap.exists()) {
    throw new Error('La sala no existe o ya fue retirada.');
  }
  const m = matchSnap.data();
  const status = String(m.status ?? '');
  if (status === 'CANCELLED') return;
  if (status !== 'WAITING' && status !== 'ACTIVE') {
    throw new Error('Solo se pueden cancelar salas en espera o en curso antes del fallo.');
  }

  const participantIds = Array.isArray(m.participant_ids)
    ? (m.participant_ids as string[])
    : [];
  const isEventMatch = m.match_kind === 'EVENT';

  if (actor.role !== 'ADMIN') {
    if (isEventMatch) {
      throw new Error(
        'Los duelos de Eventos Especiales solo pueden ser cancelados por el Administrador.'
      );
    }
    if (!participantIds.includes(actor.id)) {
      throw new Error('No participas en esta sala.');
    }
  }

  try {
    await updateDoc(matchRef, {
      status: 'CANCELLED',
      is_public: false,
      phase_ends_at: null,
      awaiting_turn_narration: false,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `matches/${matchId}`);
  }

  // Clean up any pending outgoing direct challenge invites tied to this room
  try {
    const invSnap = await getDocs(
      query(
        collection(db, 'invites'),
        where('sender_id', '==', actor.id),
        where('match_id', '==', matchId),
        limit(10)
      )
    );
    for (const invDoc of invSnap.docs) {
      await deleteDoc(invDoc.ref).catch(() => {});
    }
  } catch {
    // Non-blocking cleanup
  }

  const actorHandle = normalizeUsername(actor.username) || 'litigante';
  const caseTitle = String(m.case_title ?? 'Audiencia').slice(0, 120);
  const roomCode = String(m.code ?? '');

  for (const peerUid of participantIds) {
    if (!peerUid || peerUid === actor.id) continue;
    void sendAppNotification({
      recipientId: peerUid,
      kind: 'MATCH_CANCELLED',
      title: `Sala ${roomCode} cancelada`,
      body: `@${actorHandle} canceló la sala "${caseTitle}". Puedes abrir o unirte a una nueva audiencia desde el lobby.`,
      link: '/dashboard',
      actorUsername: actorHandle,
    });
  }
}

export async function adminCancelSpecialEvent(
  event: SpecialEvent,
  reasonRaw: string
): Promise<{ cancelledMatches: number; notifiedUsers: number }> {
  if (event.status === 'FINISHED') {
    throw new Error('Este evento ya finalizó y tiene un campeón coronado.');
  }
  if (event.status === 'CANCELLED') {
    throw new Error('Este evento especial ya fue cancelado.');
  }

  const cleanReason =
    reasonRaw.trim().slice(0, 300) || 'Cancelado por emergencia administrativa.';

  try {
    await updateDoc(doc(db, 'special_events', event.id), {
      status: 'CANCELLED',
      cancel_reason: cleanReason,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `special_events/${event.id}`);
  }

  // Cancel any non-finished matches linked to this special event
  let cancelledMatches = 0;
  try {
    const matchesSnap = await getDocs(
      query(collection(db, 'matches'), where('event_id', '==', event.id), limit(100))
    );
    const openDocs = matchesSnap.docs.filter((d) => {
      const st = String(d.data().status ?? '');
      return st === 'WAITING' || st === 'ACTIVE' || st === 'DELIBERATING';
    });
    for (let i = 0; i < openDocs.length; i += 400) {
      const batch = writeBatch(db);
      openDocs.slice(i, i + 400).forEach((d) => {
        batch.update(d.ref, {
          status: 'CANCELLED',
          is_public: false,
          phase_ends_at: null,
          awaiting_turn_narration: false,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }
    cancelledMatches = openDocs.length;
  } catch {
    // Continue notifying registered users
  }

  // Notify registered or pending participants immediately
  let notifiedUsers = 0;
  try {
    const regsSnap = await getDocs(
      collection(db, 'special_events', event.id, 'registrations')
    );
    const targets = regsSnap.docs.filter((d) => {
      const st = String(d.data().status ?? '');
      return st === 'PENDING' || st === 'APPROVED';
    });
    for (const regDoc of targets) {
      const uid = String(regDoc.data().uid ?? regDoc.id);
      if (!uid) continue;
      notifiedUsers++;
      void sendAppNotification({
        recipientId: uid,
        kind: 'EVENT_CANCELLED',
        title: `Evento Cancelado por Emergencia: ${event.title}`,
        body: `El torneo especial "${event.title}" fue cancelado. Motivo: ${cleanReason}`,
        link: '/events',
        actorUsername: 'admin',
      });
    }
  } catch {
    // Non-blocking
  }

  return { cancelledMatches, notifiedUsers };
}

// ---------- COMPLAINTS & SUGGESTIONS (/feedback) ----------

function mapFeedbackDoc(id: string, d: Record<string, unknown>): FeedbackItem {
  return {
    id,
    uid: String(d.uid ?? ''),
    username: String(d.username ?? ''),
    full_name: String(d.full_name ?? ''),
    category: d.category === 'QUEJA' ? 'QUEJA' : 'SUGERENCIA',
    subject: String(d.subject ?? ''),
    message: String(d.message ?? ''),
    status: d.status === 'REVIEWED' ? 'REVIEWED' : 'PENDING',
    admin_note: String(d.admin_note ?? ''),
    created_at: tsToIso(d.createdAt),
    updated_at: tsToIso(d.updatedAt),
  };
}

export async function submitUserFeedback(
  me: UserProfile,
  params: { category: FeedbackCategory; subject: string; message: string }
): Promise<void> {
  const check = validateFeedbackPayload(params);
  if (!check.valid) {
    throw new Error(check.error || 'Revisa los campos de tu mensaje.');
  }

  const feedbackId = makeDocId('fb');
  const handle = normalizeUsername(me.username) || 'litigante';

  try {
    await setDoc(doc(db, 'feedback', feedbackId), {
      uid: me.id,
      username: handle,
      full_name: (me.full_name || '').trim().slice(0, 120),
      category: check.category,
      subject: check.subject,
      message: check.message,
      status: 'PENDING',
      admin_note: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `feedback/${feedbackId}`);
  }

  void sendAppNotification({
    recipientId: 'ADMIN',
    kind: 'FEEDBACK_SUBMITTED',
    title: `Nueva ${check.category === 'QUEJA' ? 'Queja' : 'Sugerencia'} de @${handle}`,
    body: `${check.subject}: ${check.message.slice(0, 220)}`,
    link: '/admin',
    actorUsername: handle,
  });
}

export function subscribeMyFeedback(
  uid: string,
  onData: (items: FeedbackItem[]) => void
): () => void {
  const q = query(collection(db, 'feedback'), where('uid', '==', uid), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapFeedbackDoc(d.id, d.data()))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      onData(list);
    },
    () => {}
  );
}

export function subscribeAllFeedback(
  onData: (items: FeedbackItem[]) => void
): () => void {
  const q = query(collection(db, 'feedback'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapFeedbackDoc(d.id, d.data()))
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === 'PENDING' ? -1 : 1;
          return b.created_at.localeCompare(a.created_at);
        });
      onData(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'feedback');
    }
  );
}

export async function adminReviewFeedback(
  item: FeedbackItem,
  adminNoteRaw: string
): Promise<void> {
  const cleanNote = adminNoteRaw.trim().slice(0, 400);
  try {
    await updateDoc(doc(db, 'feedback', item.id), {
      status: 'REVIEWED',
      admin_note: cleanNote,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `feedback/${item.id}`);
  }

  void sendAppNotification({
    recipientId: item.uid,
    kind: 'FEEDBACK_REVIEWED',
    title: `Respuesta sobre: ${item.subject}`,
    body:
      cleanNote ||
      `El Administrador revisó tu ${item.category === 'QUEJA' ? 'queja' : 'sugerencia'}.`,
    link: '/dashboard',
    actorUsername: 'admin',
  });
}

export async function adminDeleteFeedback(feedbackId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'feedback', feedbackId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `feedback/${feedbackId}`);
  }
}

// ---------- ADMIN BROADCAST ANNOUNCEMENTS (/announcements) ----------

export async function adminSendBroadcastAnnouncement(
  admin: UserProfile,
  params: { title: string; body: string }
): Promise<{ announcementId: string; recipientCount: number }> {
  const check = validateAnnouncementPayload(params);
  if (!check.valid) {
    throw new Error(check.error || 'Revisa el título y mensaje del comunicado.');
  }

  const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
  const recipientIds = usersSnap.docs
    .filter((d) => d.id !== admin.id && d.data().role !== 'ADMIN')
    .map((d) => d.id);

  const announcementId = makeDocId('ann');
  const actorHandle = normalizeUsername(admin.username) || 'admin';
  const safeTitle = check.title.slice(0, 140);
  const safeBody = check.body.slice(0, 580);

  try {
    const firstBatch = writeBatch(db);
    firstBatch.set(doc(db, 'announcements', announcementId), {
      title: safeTitle,
      body: safeBody,
      sent_by: admin.id,
      recipient_count: recipientIds.length,
      createdAt: serverTimestamp(),
    });

    const firstChunk = recipientIds.slice(0, 399);
    firstChunk.forEach((uid, idx) => {
      const notifId = makeDocId(`annn_${idx}`);
      firstBatch.set(doc(db, 'notifications', notifId), {
        recipient_id: uid,
        kind: 'ADMIN_ANNOUNCEMENT',
        title: safeTitle,
        body: safeBody,
        link: '/dashboard',
        read: false,
        actor_username: actorHandle,
        createdAt: serverTimestamp(),
      });
    });
    await firstBatch.commit();

    for (let i = 399; i < recipientIds.length; i += 400) {
      const nextBatch = writeBatch(db);
      const chunk = recipientIds.slice(i, i + 400);
      chunk.forEach((uid, idx) => {
        const notifId = makeDocId(`annn_${i + idx}`);
        nextBatch.set(doc(db, 'notifications', notifId), {
          recipient_id: uid,
          kind: 'ADMIN_ANNOUNCEMENT',
          title: safeTitle,
          body: safeBody,
          link: '/dashboard',
          read: false,
          actor_username: actorHandle,
          createdAt: serverTimestamp(),
        });
      });
      await nextBatch.commit();
    }

    return { announcementId, recipientCount: recipientIds.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `announcements/${announcementId}`);
  }
}

export function subscribeRecentAnnouncements(
  onData: (items: AdminAnnouncement[]) => void
): () => void {
  const q = query(collection(db, 'announcements'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const a = d.data();
          return {
            id: d.id,
            title: String(a.title ?? ''),
            body: String(a.body ?? ''),
            sent_by: String(a.sent_by ?? ''),
            recipient_count: Number(a.recipient_count ?? 0),
            created_at: tsToIso(a.createdAt),
          };
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      onData(list);
    },
    () => {}
  );
}



