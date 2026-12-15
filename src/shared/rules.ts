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
  id: number;
  intro_sec: number;
  opening_sec: number;
  debate_sec: number;
  judge_q_sec: number;
  closing_sec: number;
  points_win: number;
  points_loss: number;
  whatsapp_phone: string;
  judge_strictness: 'MODERADO' | 'ALTO' | 'IMPLACABLE';
  music_enabled: number;
  music_narration_url: string;
  music_narration_name: string;
  music_debate_url: string;
  music_debate_name: string;
  music_verdict_url: string;
  music_verdict_name: string;
  music_vol_narration: number;
  music_vol_debate: number;
  music_vol_verdict: number;
}

export function resolveStageAudioConfig(
  stage: AudioStage,
  settings: Pick<
    GameSettings,
    | 'music_enabled'
    | 'music_narration_url'
    | 'music_debate_url'
    | 'music_verdict_url'
    | 'music_vol_narration'
    | 'music_vol_debate'
    | 'music_vol_verdict'
  >
): { enabled: boolean; url: string; volume: number } {
  const clampVol = (pct: number) => Math.max(0, Math.min(100, Number(pct) || 0)) / 100;
  if (settings.music_enabled !== 1) {
    return { enabled: false, url: '', volume: 0 };
  }
  if (stage === 'narration') {
    return {
      enabled: true,
      url: settings.music_narration_url || '',
      volume: clampVol(settings.music_vol_narration),
    };
  }
  if (stage === 'debate') {
    return {
      enabled: true,
      url: settings.music_debate_url || settings.music_narration_url || '',
      volume: clampVol(settings.music_vol_debate),
    };
  }
  return {
    enabled: true,
    url: settings.music_verdict_url || settings.music_narration_url || '',
    volume: clampVol(settings.music_vol_verdict),
  };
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

export function parseSqliteUtcMs(timestamp: string | null | undefined): number {
  if (!timestamp) return 0;
  const iso = timestamp.includes('T')
    ? timestamp
    : `${timestamp.replace(' ', 'T')}Z`;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function isUserOnline(lastSeen: string | null | undefined, nowMs = Date.now()): boolean {
  const seenMs = parseSqliteUtcMs(lastSeen);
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
