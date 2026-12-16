export const LEGAL_BRANCHES = [
  'Penal',
  'Civil',
  'Constitucional',
  'Laboral',
  'Controversia Nacional',
] as const;

export type LegalBranch = (typeof LEGAL_BRANCHES)[number];
export type MatchMode = '1v1' | '2v2';
export type TeamSide = 'A' | 'B';

export type AudioStage = 'narration' | 'debate' | 'verdict';

export interface GameSettings {
  id: string;
  intro_sec: number;
  opening_sec: number;
  debate_sec: number;
  judge_q_sec: number;
  closing_sec: number;
  points_win: number;
  points_loss: number;
  whatsapp_phone: string;
  whatsapp_group_url: string;
  judge_strictness: 'MODERADO' | 'ALTO' | 'IMPLACABLE';
  music_enabled: number;
  music_narration_id: string;
  music_narration_name: string;
  music_narration_mime: string;
  music_narration_chunks: number;
  music_debate_id: string;
  music_debate_name: string;
  music_debate_mime: string;
  music_debate_chunks: number;
  music_verdict_id: string;
  music_verdict_name: string;
  music_verdict_mime: string;
  music_verdict_chunks: number;
  music_vol_narration: number;
  music_vol_debate: number;
  music_vol_verdict: number;
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  id: 'global',
  intro_sec: 40,
  opening_sec: 75,
  debate_sec: 90,
  judge_q_sec: 45,
  closing_sec: 60,
  points_win: 25,
  points_loss: -15,
  whatsapp_phone: '51986460981',
  whatsapp_group_url: '',
  judge_strictness: 'ALTO',
  music_enabled: 1,
  music_narration_id: '',
  music_narration_name: '',
  music_narration_mime: '',
  music_narration_chunks: 0,
  music_debate_id: '',
  music_debate_name: '',
  music_debate_mime: '',
  music_debate_chunks: 0,
  music_verdict_id: '',
  music_verdict_name: '',
  music_verdict_mime: '',
  music_verdict_chunks: 0,
  music_vol_narration: 45,
  music_vol_debate: 15,
  music_vol_verdict: 50,
};

export function resolveStageAudioConfig(
  stage: AudioStage,
  settings: Pick<
    GameSettings,
    | 'music_enabled'
    | 'music_narration_id'
    | 'music_narration_mime'
    | 'music_narration_chunks'
    | 'music_debate_id'
    | 'music_debate_mime'
    | 'music_debate_chunks'
    | 'music_verdict_id'
    | 'music_verdict_mime'
    | 'music_verdict_chunks'
    | 'music_vol_narration'
    | 'music_vol_debate'
    | 'music_vol_verdict'
  >
): { enabled: boolean; trackId: string; mime: string; chunkCount: number; volume: number } {
  const clampVol = (pct: number) => Math.max(0, Math.min(100, Number(pct) || 0)) / 100;
  if (settings.music_enabled !== 1) {
    return { enabled: false, trackId: '', mime: '', chunkCount: 0, volume: 0 };
  }
  const fallbackTrack = {
    trackId: settings.music_narration_id || '',
    mime: settings.music_narration_mime || '',
    chunkCount: settings.music_narration_chunks || 0,
  };
  if (stage === 'narration') {
    return {
      enabled: true,
      ...fallbackTrack,
      volume: clampVol(settings.music_vol_narration),
    };
  }
  if (stage === 'debate') {
    const hasCustom = Boolean(settings.music_debate_id);
    return {
      enabled: true,
      trackId: hasCustom ? settings.music_debate_id : fallbackTrack.trackId,
      mime: hasCustom ? settings.music_debate_mime : fallbackTrack.mime,
      chunkCount: hasCustom ? settings.music_debate_chunks : fallbackTrack.chunkCount,
      volume: clampVol(settings.music_vol_debate),
    };
  }
  const hasCustomVerdict = Boolean(settings.music_verdict_id);
  return {
    enabled: true,
    trackId: hasCustomVerdict ? settings.music_verdict_id : fallbackTrack.trackId,
    mime: hasCustomVerdict ? settings.music_verdict_mime : fallbackTrack.mime,
    chunkCount: hasCustomVerdict ? settings.music_verdict_chunks : fallbackTrack.chunkCount,
    volume: clampVol(settings.music_vol_verdict),
  };
}

export function detectValidAudioFormatClient(
  bytes: Uint8Array,
  mimeHint: string
): { ext: 'mp3' | 'wav' | 'ogg' | 'm4a' | 'webm'; mime: string } | null {
  if (bytes.length < 12) return null;
  const ascii = (start: number, end: number) =>
    String.fromCharCode(...bytes.slice(start, end));

  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') {
    return { ext: 'wav', mime: 'audio/wav' };
  }
  if (ascii(0, 4) === 'OggS') {
    return { ext: 'ogg', mime: 'audio/ogg' };
  }
  if (ascii(0, 3) === 'ID3') {
    return { ext: 'mp3', mime: 'audio/mpeg' };
  }
  if (ascii(4, 8) === 'ftyp') {
    return { ext: 'm4a', mime: 'audio/mp4' };
  }
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { ext: 'webm', mime: 'audio/webm' };
  }
  const hint = mimeHint.toLowerCase();
  if (hint.includes('mpeg') || hint.includes('mp3')) {
    const limit = Math.min(bytes.length - 1, 64);
    for (let i = 0; i < limit; i++) {
      if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) {
        return { ext: 'mp3', mime: 'audio/mpeg' };
      }
    }
  }
  return null;
}

export const RANK_TIERS = [
  { min: 0, max: 199, title: 'Estudiante de 1er Ciclo' },
  { min: 200, max: 499, title: 'Practicante Preprofesional' },
  { min: 500, max: 999, title: 'Secigrista' },
  { min: 1000, max: 1999, title: 'Abogado Litigante' },
  { min: 2000, max: Infinity, title: 'Magistrado Supremo' },
] as const;

export function calculateRankTitle(points: number): string {
  const safePoints = Math.max(0, Math.floor(points));
  for (const tier of RANK_TIERS) {
    if (safePoints >= tier.min && safePoints <= tier.max) {
      return tier.title;
    }
  }
  return 'Estudiante de 1er Ciclo';
}

export function getNextRankInfo(points: number): {
  currentTitle: string;
  nextTitle: string | null;
  pointsNeeded: number;
  progressPercent: number;
} {
  const safePoints = Math.max(0, Math.floor(points));
  const idx = RANK_TIERS.findIndex((t) => safePoints >= t.min && safePoints <= t.max);
  const currentIdx = idx === -1 ? 0 : idx;
  const current = RANK_TIERS[currentIdx];
  const next = RANK_TIERS[currentIdx + 1] ?? null;

  if (!next) {
    return {
      currentTitle: current.title,
      nextTitle: null,
      pointsNeeded: 0,
      progressPercent: 100,
    };
  }

  const span = next.min - current.min;
  const progress = Math.min(100, Math.max(0, Math.round(((safePoints - current.min) / span) * 100)));
  return {
    currentTitle: current.title,
    nextTitle: next.title,
    pointsNeeded: Math.max(0, next.min - safePoints),
    progressPercent: progress,
  };
}

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function validateUsername(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = normalizeUsername(raw);
  if (normalized.length < 3 || normalized.length > 24) {
    return {
      valid: false,
      normalized,
      error: 'El usuario debe tener entre 3 y 24 caracteres.',
    };
  }
  if (!/^[a-z0-9_]+$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Solo se permiten letras minúsculas, números y guion bajo (_).',
    };
  }
  return { valid: true, normalized };
}

export function validateFullName(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = String(raw || '')
    .trim()
    .replace(/\s+/g, ' ');
  if (normalized.length < 3 || normalized.length > 120) {
    return {
      valid: false,
      normalized,
      error: 'Ingresa tus nombres y apellidos completos (entre 3 y 120 caracteres).',
    };
  }
  return { valid: true, normalized };
}

export function validateEmail(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = String(raw || '').trim().toLowerCase();
  if (!normalized || normalized.length > 180 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Ingresa un correo electrónico válido.',
    };
  }
  return { valid: true, normalized };
}

export function validatePassword(raw: string): { valid: boolean; error?: string } {
  if (typeof raw !== 'string' || raw.length < 6) {
    return {
      valid: false,
      error: 'La contraseña debe tener al menos 6 caracteres.',
    };
  }
  if (raw.length > 100) {
    return {
      valid: false,
      error: 'La contraseña no puede superar los 100 caracteres.',
    };
  }
  return { valid: true };
}

export function validatePhoneNumber(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = String(raw || '').trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/[^0-9]/g, '');
  if (digits.length < 7 || digits.length > 18) {
    return {
      valid: false,
      normalized: '',
      error: 'Ingresa un número de celular válido (7 a 18 dígitos, ej. +51 986 460 981).',
    };
  }
  const normalized = `${hasPlus ? '+' : ''}${digits}`.slice(0, 24);
  return { valid: true, normalized };
}

export function validateWhatsAppGroupUrl(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }
  if (trimmed.length > 300) {
    return {
      valid: false,
      normalized: trimmed,
      error: 'El enlace del grupo de WhatsApp no puede superar los 300 caracteres.',
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalized: trimmed,
        error: 'El enlace del grupo debe iniciar con https:// (ej. https://chat.whatsapp.com/...).',
      };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Ingresa una URL válida para el grupo de WhatsApp (ej. https://chat.whatsapp.com/...).',
    };
  }
}

export function buildWhatsAppPremiumUrl(phone: string, username: string): string {
  const cleanPhone = phone.replace(/[^0-9]/g, '') || '51986460981';
  const cleanUser = normalizeUsername(username) || 'usuario';
  const message = `Hola, quiero desbloquear las habilidades premium en IUS DEBATE PERU para mi usuario @${cleanUser}.`;
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppUnbanUrl(phone: string, username: string): string {
  const cleanPhone = phone.replace(/[^0-9]/g, '') || '51986460981';
  const cleanUser = normalizeUsername(username) || 'usuario';
  const message = `Hola, mi cuenta @${cleanUser} fue suspendida en IUS DEBATE PERU y solicito revisión para reactivarla.`;
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}

export function parseTimestampMs(timestamp: string | null | undefined): number {
  if (!timestamp) return 0;
  const iso = timestamp.includes('T')
    ? timestamp
    : `${timestamp.replace(' ', 'T')}Z`;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function isUserOnline(lastSeen: string | null | undefined, nowMs = Date.now()): boolean {
  const seenMs = parseTimestampMs(lastSeen);
  if (!seenMs) return false;
  return nowMs - seenMs <= 30_000;
}

export const PHASE_META = [
  {
    phase: 0,
    title: 'Sala de Espera',
    shortTitle: 'Espera',
    description: 'Esperando la conformación de los equipos para instalar la audiencia.',
  },
  {
    phase: 1,
    title: 'Lectura del Expediente',
    shortTitle: 'Expediente',
    description: 'Revisión conjunta de los hechos, posturas y normas en conflicto.',
  },
  {
    phase: 2,
    title: 'Alegato de Apertura',
    shortTitle: 'Apertura',
    description: 'Exposición inicial de la teoría del caso por cada parte.',
  },
  {
    phase: 3,
    title: 'Choque de Argumentos y Réplica',
    shortTitle: 'Choque (2 Rondas)',
    description: 'Confrontación directa de fundamentos jurídicos y refutación en dos rondas.',
  },
  {
    phase: 4,
    title: 'Pregunta Relámpago del Juez IA',
    shortTitle: 'Juez IA',
    description: 'Interrogatorio decisivo formulado por el Juez según lo alegado en sala.',
  },
  {
    phase: 5,
    title: 'Alegato de Clausura',
    shortTitle: 'Clausura',
    description: 'Conclusiones finales y petitorio ante el tribunal.',
  },
] as const;

export interface TurnTransitionResult {
  finishedDebate: boolean;
  nextPhase: number;
  nextTurnTeam: 'A' | 'B' | 'ALL';
  nextTurnStep: number;
  durationSec: number;
  requiresJudgeQuestion: boolean;
}

export function getNextCourtroomStep(
  state: {
    current_phase: number;
    current_turn_team: string;
    turn_step: number;
  },
  settings: Pick<
    GameSettings,
    'intro_sec' | 'opening_sec' | 'debate_sec' | 'judge_q_sec' | 'closing_sec'
  >
): TurnTransitionResult {
  const { current_phase, current_turn_team, turn_step } = state;

  if (current_phase <= 1) {
    return {
      finishedDebate: false,
      nextPhase: 2,
      nextTurnTeam: 'A',
      nextTurnStep: 0,
      durationSec: settings.opening_sec,
      requiresJudgeQuestion: false,
    };
  }

  if (current_phase === 2) {
    if (current_turn_team === 'A') {
      return {
        finishedDebate: false,
        nextPhase: 2,
        nextTurnTeam: 'B',
        nextTurnStep: 1,
        durationSec: settings.opening_sec,
        requiresJudgeQuestion: false,
      };
    }
    return {
      finishedDebate: false,
      nextPhase: 3,
      nextTurnTeam: 'A',
      nextTurnStep: 0,
      durationSec: settings.debate_sec,
      requiresJudgeQuestion: false,
    };
  }

  if (current_phase === 3) {
    if (turn_step === 0) {
      return {
        finishedDebate: false,
        nextPhase: 3,
        nextTurnTeam: 'B',
        nextTurnStep: 1,
        durationSec: settings.debate_sec,
        requiresJudgeQuestion: false,
      };
    }
    if (turn_step === 1) {
      return {
        finishedDebate: false,
        nextPhase: 3,
        nextTurnTeam: 'A',
        nextTurnStep: 2,
        durationSec: settings.debate_sec,
        requiresJudgeQuestion: false,
      };
    }
    if (turn_step === 2) {
      return {
        finishedDebate: false,
        nextPhase: 3,
        nextTurnTeam: 'B',
        nextTurnStep: 3,
        durationSec: settings.debate_sec,
        requiresJudgeQuestion: false,
      };
    }
    return {
      finishedDebate: false,
      nextPhase: 4,
      nextTurnTeam: 'A',
      nextTurnStep: 0,
      durationSec: settings.judge_q_sec,
      requiresJudgeQuestion: true,
    };
  }

  if (current_phase === 4) {
    if (current_turn_team === 'A') {
      return {
        finishedDebate: false,
        nextPhase: 4,
        nextTurnTeam: 'B',
        nextTurnStep: 1,
        durationSec: settings.judge_q_sec,
        requiresJudgeQuestion: false,
      };
    }
    return {
      finishedDebate: false,
      nextPhase: 5,
      nextTurnTeam: 'A',
      nextTurnStep: 0,
      durationSec: settings.closing_sec,
      requiresJudgeQuestion: false,
    };
  }

  if (current_phase === 5) {
    if (current_turn_team === 'A') {
      return {
        finishedDebate: false,
        nextPhase: 5,
        nextTurnTeam: 'B',
        nextTurnStep: 1,
        durationSec: settings.closing_sec,
        requiresJudgeQuestion: false,
      };
    }
    return {
      finishedDebate: true,
      nextPhase: 6,
      nextTurnTeam: 'ALL',
      nextTurnStep: 0,
      durationSec: 0,
      requiresJudgeQuestion: false,
    };
  }

  return {
    finishedDebate: true,
    nextPhase: 6,
    nextTurnTeam: 'ALL',
    nextTurnStep: 0,
    durationSec: 0,
    requiresJudgeQuestion: false,
  };
}

export function buildTurnNarrationPrompt(params: {
  speakerName: string;
  speakerTeam: 'A' | 'B';
  content: string;
  wasCutOff: boolean;
  nextPhase: number;
  nextTurnTeam: 'A' | 'B' | 'ALL';
  judgeQuestion?: string;
}): string {
  const speakerTeamLabel = params.speakerTeam === 'A' ? 'Equipo A, a favor' : 'Equipo B, en contra';
  const nextTeamLabel = params.nextTurnTeam === 'A' ? 'Equipo A' : 'Equipo B';
  const cleanBody = params.content.trim().slice(0, 3200);
  const isEmptyTimeout =
    !cleanBody || cleanBody === '[Tiempo agotado sin envío adicional]';

  const argumentPart = isEmptyTimeout
    ? `El ${speakerTeamLabel} (${params.speakerName}) agotó su tiempo sin enviar un nuevo alegato.`
    : `El ${speakerTeamLabel}, ${params.speakerName}, expuso lo siguiente: ${cleanBody}${params.wasCutOff ? ' (corte automático al llegar el reloj a cero).' : '.'}`;

  const judgePart =
    params.nextPhase === 4 && params.judgeQuestion
      ? ` Atención en sala, pregunta relámpago del Juez Supremo: ${params.judgeQuestion.trim()}.`
      : '';

  const handoffPart = ` Ahora es el turno del ${nextTeamLabel}. Al terminar esta lectura comenzará tu tiempo para responder.`;

  return `${argumentPart}${judgePart}${handoffPart}`.slice(0, 4400);
}

export interface DebateTurnNarrationUpdate {
  finishedDebate: boolean;
  status: 'ACTIVE' | 'DELIBERATING';
  current_phase: number;
  current_turn_team: 'A' | 'B' | 'ALL';
  turn_step: number;
  phase_ends_at: number | null;
  awaiting_turn_narration: boolean;
  narration_message_id: string;
  narration_speaker_name: string;
  narration_team: 'A' | 'B' | 'JUDGE' | '';
  narration_text: string;
  narration_duration_sec: number;
}

export function resolveDebateSubmissionState(params: {
  current_phase: number;
  current_turn_team: 'A' | 'B' | 'ALL';
  turn_step: number;
  speakerName: string;
  speakerTeam: 'A' | 'B';
  messageId: string;
  content: string;
  wasCutOff: boolean;
  judgeQuestion?: string;
  settings: Pick<
    GameSettings,
    'intro_sec' | 'opening_sec' | 'debate_sec' | 'judge_q_sec' | 'closing_sec'
  >;
}): DebateTurnNarrationUpdate {
  const transition = getNextCourtroomStep(
    {
      current_phase: params.current_phase,
      current_turn_team: params.current_turn_team,
      turn_step: params.turn_step,
    },
    params.settings
  );

  if (transition.finishedDebate) {
    return {
      finishedDebate: true,
      status: 'DELIBERATING',
      current_phase: 6,
      current_turn_team: 'ALL',
      turn_step: 0,
      phase_ends_at: null,
      awaiting_turn_narration: false,
      narration_message_id: '',
      narration_speaker_name: '',
      narration_team: '',
      narration_text: '',
      narration_duration_sec: 0,
    };
  }

  const narrationText = buildTurnNarrationPrompt({
    speakerName: params.speakerName,
    speakerTeam: params.speakerTeam,
    content: params.content,
    wasCutOff: params.wasCutOff,
    nextPhase: transition.nextPhase,
    nextTurnTeam: transition.nextTurnTeam,
    judgeQuestion: params.judgeQuestion,
  });

  return {
    finishedDebate: false,
    status: 'ACTIVE',
    current_phase: transition.nextPhase,
    current_turn_team: transition.nextTurnTeam,
    turn_step: transition.nextTurnStep,
    phase_ends_at: null,
    awaiting_turn_narration: true,
    narration_message_id: params.messageId,
    narration_speaker_name: params.speakerName,
    narration_team: params.speakerTeam,
    narration_text: narrationText,
    narration_duration_sec: transition.durationSec,
  };
}

export function unlockTurnTimerAfterNarration(
  durationSec: number,
  nowMs = Date.now()
): { awaiting_turn_narration: false; phase_ends_at: number } {
  const safeDuration = Math.max(5, Math.floor(Number(durationSec) || 60));
  return {
    awaiting_turn_narration: false,
    phase_ends_at: nowMs + safeDuration * 1000,
  };
}

export function applyPointsDelta(currentPoints: number, delta: number): {
  points: number;
  rankTitle: string;
} {
  const nextPoints = Math.max(0, currentPoints + delta);
  return {
    points: nextPoints,
    rankTitle: calculateRankTitle(nextPoints),
  };
}

export const MAX_SKILLS_PER_DEBATE = 2;

export type MatchKind = 'STANDARD' | 'RANDOM' | 'EVENT';

export type NotificationKind =
  | 'FRIEND_REQUEST'
  | 'FRIEND_ACCEPTED'
  | 'MATCH_INVITE'
  | 'RANDOM_MATCH_FOUND'
  | 'ADMIN_SCORE_UPDATE'
  | 'ADMIN_PREMIUM_UPDATE'
  | 'ADMIN_ANNOUNCEMENT'
  | 'EVENT_NEW_ENROLLMENT'
  | 'EVENT_APPROVED'
  | 'EVENT_MATCH_READY'
  | 'EVENT_CHAMPION'
  | 'EVENT_CANCELLED'
  | 'MATCH_CANCELLED'
  | 'FEEDBACK_SUBMITTED'
  | 'FEEDBACK_REVIEWED'
  | 'NEW_USER_REGISTERED';

export type SpecialEventComplexity = 'ALTO IMPACTO' | 'CRISIS CONSTITUCIONAL' | 'SUPREMO';
export type SpecialEventStatus = 'REGISTRATION' | 'IN_PROGRESS' | 'FINISHED' | 'CANCELLED';
export type FeedbackCategory = 'QUEJA' | 'SUGERENCIA';

export function validateFeedbackPayload(input: {
  category: string;
  subject: string;
  message: string;
}): {
  valid: boolean;
  category: FeedbackCategory;
  subject: string;
  message: string;
  error?: string;
} {
  const category: FeedbackCategory = input.category === 'QUEJA' ? 'QUEJA' : 'SUGERENCIA';
  const subject = String(input.subject || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 120);
  const message = String(input.message || '').trim().slice(0, 1200);

  if (message.length < 6) {
    return {
      valid: false,
      category,
      subject,
      message,
      error: 'Escribe al menos 6 caracteres para enviar tu queja o sugerencia.',
    };
  }
  return {
    valid: true,
    category,
    subject: subject || (category === 'QUEJA' ? 'Reporte de usuario' : 'Sugerencia de mejora'),
    message,
  };
}

export function validateAnnouncementPayload(input: {
  title: string;
  body: string;
}): { valid: boolean; title: string; body: string; error?: string } {
  const title = String(input.title || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 140);
  const body = String(input.body || '').trim().slice(0, 580);

  if (title.length < 3) {
    return {
      valid: false,
      title,
      body,
      error: 'El título del comunicado debe tener al menos 3 caracteres.',
    };
  }
  if (body.length < 6) {
    return {
      valid: false,
      title,
      body,
      error: 'El mensaje del comunicado debe tener al menos 6 caracteres.',
    };
  }
  return { valid: true, title, body };
}

export function buildWhatsAppEventUrl(
  phone: string,
  username: string,
  eventTitle: string
): string {
  const cleanPhone = phone.replace(/[^0-9]/g, '') || '51986460981';
  const cleanUser = normalizeUsername(username) || 'usuario';
  const cleanEvent = String(eventTitle || 'Evento Especial').trim().slice(0, 120);
  const message = `Hola, quiero inscribirme y solicitar acceso al Evento Especial "${cleanEvent}" en IUS DEBATE PERU con mi usuario @${cleanUser}.`;
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}

/**
 * Resolves the designated primary speaker UID for the active team turn.
 * In 2v2, rotates across teammates by phase & turn_step so both co-litigants lead turns
 * and only 1 client triggers 00:00 auto-cutoff without double-submit collisions.
 */
export function getDesignatedSpeakerForTurn(params: {
  mode: MatchMode;
  current_phase: number;
  current_turn_team: 'A' | 'B' | 'ALL';
  turn_step: number;
  teamAIds: string[];
  teamBIds: string[];
}): string | null {
  if (params.current_turn_team === 'ALL' || params.current_phase < 2 || params.current_phase > 5) {
    return null;
  }
  const roster = params.current_turn_team === 'A' ? params.teamAIds : params.teamBIds;
  if (roster.length === 0) return null;
  if (params.mode === '1v1' || roster.length === 1) {
    return roster[0];
  }
  // Rotate between index 0 and 1 across phases and rounds:
  // Phase 2 (Apertura) -> 0
  // Phase 3 (Choque Ronda 1, step 0/1) -> 1; Phase 3 (Choque Ronda 2, step 2/3) -> 0
  // Phase 4 (Pregunta Juez) -> 1
  // Phase 5 (Clausura) -> 0
  let slot = 0;
  if (params.current_phase === 3) {
    slot = params.turn_step <= 1 ? 1 : 0;
  } else if (params.current_phase === 4) {
    slot = 1;
  }
  return roster[slot % roster.length] ?? roster[0];
}

export interface MatchmakingCandidate {
  uid: string;
  username: string;
  mode: MatchMode;
  legal_branch: string;
  status: string;
  updatedAtMs: number;
}

export const MATCHMAKING_STALE_MS = 90_000;

export function canTicketsPair(
  a: MatchmakingCandidate,
  b: MatchmakingCandidate,
  nowMs = Date.now()
): boolean {
  if (a.uid === b.uid) return false;
  if (a.status !== 'WAITING' || b.status !== 'WAITING') return false;
  if (a.mode !== b.mode) return false;
  if (nowMs - a.updatedAtMs > MATCHMAKING_STALE_MS) return false;
  if (nowMs - b.updatedAtMs > MATCHMAKING_STALE_MS) return false;

  const branchA = a.legal_branch || 'Aleatoria';
  const branchB = b.legal_branch || 'Aleatoria';
  return branchA === 'Aleatoria' || branchB === 'Aleatoria' || branchA === branchB;
}

export function resolveMatchedBranch(
  tickets: Array<{ legal_branch: string }>,
  fallbackIndex = 0
): LegalBranch {
  for (const t of tickets) {
    if (LEGAL_BRANCHES.includes(t.legal_branch as LegalBranch)) {
      return t.legal_branch as LegalBranch;
    }
  }
  return LEGAL_BRANCHES[Math.abs(fallbackIndex) % LEGAL_BRANCHES.length];
}

export function selectRandomMatchGroup(
  myTicket: MatchmakingCandidate,
  candidates: MatchmakingCandidate[],
  nowMs = Date.now()
): MatchmakingCandidate[] | null {
  const neededOthers = myTicket.mode === '2v2' ? 3 : 1;
  const compatible = candidates
    .filter((c) => canTicketsPair(myTicket, c, nowMs))
    .sort((x, y) => x.updatedAtMs - y.updatedAtMs);

  if (compatible.length < neededOthers) return null;

  // If myTicket is 'Aleatoria', make sure all selected teammates/opponents are mutually compatible on branch
  if (myTicket.legal_branch === 'Aleatoria' && neededOthers > 1) {
    for (const anchor of compatible) {
      const group = [anchor];
      for (const peer of compatible) {
        if (peer.uid === anchor.uid) continue;
        if (group.every((g) => canTicketsPair(g, peer, nowMs))) {
          group.push(peer);
          if (group.length === neededOthers) return group;
        }
      }
    }
    return null;
  }

  return compatible.slice(0, neededOthers);
}

export function getTournamentRoundLabel(round: number, matchCountInRound: number): string {
  if (matchCountInRound === 1) return 'Gran Final';
  if (matchCountInRound === 2) return 'Semifinales';
  if (matchCountInRound <= 4 && round === 1) return 'Cuartos de Final';
  if (matchCountInRound <= 4) return 'Cuartos de Final';
  if (matchCountInRound <= 8) return 'Octavos de Final';
  return `Ronda ${round}`;
}

export interface AdminPlatformAnalytics {
  totalUsers: number;
  activeOnlineUsers: number;
  premiumUsers: number;
  bannedUsers: number;
  avgPoints: number;
  totalPoints: number;
  totalMatches: number;
  finishedMatches: number;
  activeMatches: number;
  matches1v1: number;
  matches2v2: number;
  standardMatches: number;
  randomMatches: number;
  eventMatches: number;
  activeEvents: number;
  totalEvents: number;
  rankDistribution: Array<{ title: string; count: number; percent: number }>;
  branchDistribution: Array<{ branch: string; count: number; percent: number }>;
  modeDistribution: Array<{ label: string; count: number; percent: number }>;
  topLitigants: Array<{ username: string; full_name: string; points: number; rank_title: string }>;
}

export function buildAdminPlatformAnalytics(
  users: Array<{
    role?: string;
    username: string;
    full_name?: string;
    points: number;
    rank_title: string;
    is_premium: number;
    is_banned: number;
    online?: boolean;
  }>,
  matches: Array<{
    mode: string;
    legal_branch: string;
    status: string;
    match_kind?: string;
  }>,
  events: Array<{
    is_active: boolean;
    status: string;
  }> = []
): AdminPlatformAnalytics {
  const litigants = users.filter((u) => u.role !== 'ADMIN');
  const pool = litigants.length > 0 ? litigants : users;
  const totalUsers = pool.length;
  const activeOnlineUsers = pool.filter((u) => Boolean(u.online)).length;
  const premiumUsers = pool.filter((u) => Number(u.is_premium) === 1).length;
  const bannedUsers = pool.filter((u) => Number(u.is_banned) === 1).length;
  const totalPoints = pool.reduce((sum, u) => sum + Math.max(0, Number(u.points) || 0), 0);
  const avgPoints = totalUsers > 0 ? Math.round(totalPoints / totalUsers) : 0;

  const rankCounts = new Map<string, number>();
  for (const tier of RANK_TIERS) {
    rankCounts.set(tier.title, 0);
  }
  for (const u of pool) {
    const title = calculateRankTitle(Number(u.points) || 0);
    rankCounts.set(title, (rankCounts.get(title) || 0) + 1);
  }
  const rankDistribution = RANK_TIERS.map((tier) => {
    const count = rankCounts.get(tier.title) || 0;
    return {
      title: tier.title,
      count,
      percent: totalUsers > 0 ? Math.round((count / totalUsers) * 100) : 0,
    };
  });

  const totalMatches = matches.length;
  const finishedMatches = matches.filter((m) => m.status === 'FINISHED').length;
  const activeMatches = matches.filter((m) => m.status === 'ACTIVE' || m.status === 'WAITING' || m.status === 'DELIBERATING').length;
  const matches1v1 = matches.filter((m) => m.mode === '1v1').length;
  const matches2v2 = matches.filter((m) => m.mode === '2v2').length;
  const standardMatches = matches.filter((m) => !m.match_kind || m.match_kind === 'STANDARD').length;
  const randomMatches = matches.filter((m) => m.match_kind === 'RANDOM').length;
  const eventMatches = matches.filter((m) => m.match_kind === 'EVENT').length;

  const branchCounts = new Map<string, number>();
  for (const b of LEGAL_BRANCHES) {
    branchCounts.set(b, 0);
  }
  for (const m of matches) {
    const b = LEGAL_BRANCHES.includes(m.legal_branch as LegalBranch)
      ? m.legal_branch
      : 'Controversia Nacional';
    branchCounts.set(b, (branchCounts.get(b) || 0) + 1);
  }
  const branchDistribution = LEGAL_BRANCHES.map((branch) => {
    const count = branchCounts.get(branch) || 0;
    return {
      branch,
      count,
      percent: totalMatches > 0 ? Math.round((count / totalMatches) * 100) : 0,
    };
  });

  const modeDistribution = [
    {
      label: '1v1 Estándar / Libre',
      count: matches.filter((m) => m.mode === '1v1' && (!m.match_kind || m.match_kind === 'STANDARD')).length,
      percent: 0,
    },
    {
      label: '2v2 Equipos',
      count: matches2v2,
      percent: 0,
    },
    {
      label: 'Emparejamiento Aleatorio',
      count: randomMatches,
      percent: 0,
    },
    {
      label: 'Eventos Especiales',
      count: eventMatches,
      percent: 0,
    },
  ].map((item) => ({
    ...item,
    percent: totalMatches > 0 ? Math.round((item.count / totalMatches) * 100) : 0,
  }));

  const topLitigants = [...pool]
    .sort((a, b) => (Number(b.points) || 0) - (Number(a.points) || 0))
    .slice(0, 6)
    .map((u) => ({
      username: u.username,
      full_name: u.full_name || '',
      points: Number(u.points) || 0,
      rank_title: u.rank_title || calculateRankTitle(Number(u.points) || 0),
    }));

  const totalEvents = events.length;
  const activeEvents = events.filter(
    (e) => e.is_active && e.status !== 'FINISHED' && e.status !== 'CANCELLED'
  ).length;

  return {
    totalUsers,
    activeOnlineUsers,
    premiumUsers,
    bannedUsers,
    avgPoints,
    totalPoints,
    totalMatches,
    finishedMatches,
    activeMatches,
    matches1v1,
    matches2v2,
    standardMatches,
    randomMatches,
    eventMatches,
    activeEvents,
    totalEvents,
    rankDistribution,
    branchDistribution,
    modeDistribution,
    topLitigants,
  };
}

export function buildFallbackAnalyticsInsight(analytics: AdminPlatformAnalytics): {
  interpretacion_estadistica: string;
  guion_narrador: string;
  recomendaciones_diarias: string[];
  ideas_eventos_especiales: Array<{
    titulo: string;
    rama: string;
    complejidad: SpecialEventComplexity;
    premio_sugerido: string;
    motivo: string;
  }>;
} {
  const sortedBranches = [...analytics.branchDistribution].sort((a, b) => b.count - a.count);
  const topBranch = sortedBranches[0];
  const quietBranch = sortedBranches[sortedBranches.length - 1];
  const secondQuietBranch = sortedBranches[sortedBranches.length - 2] ?? quietBranch;

  const sortedRanks = [...analytics.rankDistribution].sort((a, b) => b.count - a.count);
  const dominantRank = sortedRanks[0];
  const leader = analytics.topLitigants[0];
  const completionPct =
    analytics.totalMatches > 0
      ? Math.round((analytics.finishedMatches / analytics.totalMatches) * 100)
      : 0;

  const usersSentence =
    analytics.totalUsers === 0
      ? 'Aún no hay litigantes inscritos fuera de administración, por lo que la prioridad de hoy es impulsar el registro y abrir la primera competencia.'
      : `Hoy la plataforma reúne a ${analytics.totalUsers} litigantes registrados (${analytics.activeOnlineUsers} conectados ahora y ${analytics.premiumUsers} con habilidades tácticas activas). El puntaje promedio es de ${analytics.avgPoints} puntos y la mayoría se encuentra en el rango "${dominantRank?.title || 'Estudiante de 1er Ciclo'}" (${dominantRank?.percent ?? 100}%).`;

  const matchesSentence =
    analytics.totalMatches === 0
      ? 'Todavía no se han disputado audiencias en sala; activar un primer evento especial o invitar mediante salas aleatorias ayudará a encender la participación.'
      : `Se registran ${analytics.totalMatches} audiencias en total, con un ${completionPct}% ya concluidas (${analytics.finishedMatches} terminadas y ${analytics.activeMatches} en curso). La rama más debatida hasta ahora es ${topBranch?.branch || 'Penal'} (${topBranch?.count ?? 0} salas), mientras que ${quietBranch?.branch || 'Laboral'} necesita mayor impulso.`;

  const leaderSentence = leader
    ? `El primer lugar actual lo lidera @${leader.username} con ${leader.points} puntos.`
    : '';

  const interpretacion_estadistica = `${usersSentence}\n\n${matchesSentence}${leaderSentence ? ` ${leaderSentence}` : ''}`;

  const guion_narrador = `Bienvenido al panel administrativo. ${
    analytics.totalUsers === 0
      ? 'En este momento aún no hay participantes registrados en sala.'
      : `Tienes ${analytics.totalUsers} participantes registrados, con un promedio de ${analytics.avgPoints} puntos.`
  } ${
    analytics.totalMatches === 0
      ? 'Todavía no inician audiencias en la plataforma.'
      : `Se han registrado ${analytics.totalMatches} audiencias, destacando la rama de ${
          topBranch?.branch || 'Derecho Penal'
        }, mientras ${quietBranch?.branch || 'Derecho Laboral'} tiene menor participación.`
  } ${
    analytics.activeEvents === 0
      ? 'Hoy te recomiendo lanzar un Evento Especial con un premio atractivo y enviar un comunicado general para convocar a todos los usuarios.'
      : `Actualmente cuentas con ${analytics.activeEvents} evento especial activo; revisa las inscripciones pendientes y aprueba participantes para impulsar la competencia.`
  }`;

  const recomendaciones_diarias = [
    `Envía un comunicado oficial a todos los usuarios destacando el reto del día en ${quietBranch?.branch || 'Constitucional'} para mover las salas menos jugadas.`,
    analytics.activeEvents === 0
      ? 'Configura hoy un Evento Especial de eliminación directa con un premio claro (puntos extra o acceso Premium) para multiplicar las inscripciones.'
      : 'Revisa y aprueba las solicitudes pendientes del evento activo y coordina la hora de las llaves por el grupo oficial de WhatsApp.',
    'Anima el Emparejamiento Aleatorio y las duplas 2v2 para que los jugadores con menos puntos ganen experiencia rápida frente a rivales nuevos.',
    analytics.premiumUsers === 0
      ? 'Otorga acceso temporal de habilidades tácticas al ganador de la semana para motivar a más estudiantes a competir.'
      : 'Ajusta el rigor del Juez IA a ALTO o IMPLACABLE en torneos especiales para exigir mayor fundamento legal.',
  ];

  const ideas_eventos_especiales = [
    {
      titulo: `Gran Desafío ${quietBranch?.branch || 'Constitucional'} del Perú`,
      rama: quietBranch?.branch || 'Constitucional',
      complejidad: 'CRISIS CONSTITUCIONAL' as const,
      premio_sugerido: '+250 Puntos en Escalafón y Acceso Táctico Premium',
      motivo: `Impulsa la rama con menor volumen actual (${quietBranch?.count ?? 0} audiencias) mediante un caso intenso y cotidiano.`,
    },
    {
      titulo: `Copa Suprema de ${secondQuietBranch?.branch || 'Controversia Nacional'}`,
      rama: secondQuietBranch?.branch || 'Controversia Nacional',
      complejidad: 'ALTO IMPACTO' as const,
      premio_sugerido: '+180 Puntos y Título Honorífico del Tribunal',
      motivo: 'Ofrece un torneo accesible de eliminación rápida 1v1 ideal para que nuevos litigantes suban de rango.',
    },
  ];

  return {
    interpretacion_estadistica,
    guion_narrador,
    recomendaciones_diarias,
    ideas_eventos_especiales,
  };
}



