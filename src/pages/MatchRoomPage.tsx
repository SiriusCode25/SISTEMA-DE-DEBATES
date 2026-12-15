import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Clock,
  Copy,
  Crown,
  Gavel,
  Lock,
  Mic,
  MicOff,
  Music,
  Scale,
  Send,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiRequest } from '../lib/api';
import { stopCourtroomMusic, syncCourtroomStageAudio } from '../lib/audio';
import {
  isSpeechRecognitionSupported,
  speakCourtroomNarration,
  startPeruvianSpeechDictation,
  stopCourtroomNarration,
} from '../lib/speech';
import { PHASE_META, type AudioStage } from '../shared/rules';
import type { MatchSyncResponse } from '../types';

interface MatchRoomPageProps {
  matchId: number;
  onNavigate: (path: string) => void;
  onOpenPremium: () => void;
}

interface TacticalResult {
  titulo_tactico: string;
  analisis: string;
  recomendacion: string;
  objecion_procede?: boolean;
}

export function MatchRoomPage({
  matchId,
  onNavigate,
  onOpenPremium,
}: MatchRoomPageProps) {
  const { user, refreshMe } = useAuth();
  const [data, setData] = useState<MatchSyncResponse | null>(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  // Timer & auto-cutoff
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const autoCutoffSentKeyRef = useRef<string>('');

  // Input & STT
  const [draft, setDraft] = useState('');
  const [interimText, setInterimText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [submittingMsg, setSubmittingMsg] = useState(false);
  const stopDictationRef = useRef<(() => void) | null>(null);
  const draftRef = useRef('');
  const interimRef = useRef('');

  // TTS Narrator & Background Music
  const [isNarrating, setIsNarrating] = useState(false);
  const [narratorMuted, setNarratorMuted] = useState(false);
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [musicActive, setMusicActive] = useState(false);
  const hasAutoNarratedRef = useRef(false);
  const hasAutoNarratedVerdictRef = useRef(false);
  const autoAdvanceSentRef = useRef(false);

  // Tactical skills
  const [runningSkill, setRunningSkill] = useState<string | null>(null);
  const [privateTactical, setPrivateTactical] = useState<TacticalResult | null>(null);

  // Transcript scroll ref
  const transcriptContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    interimRef.current = interimText;
  }, [interimText]);

  const stopMic = useCallback(() => {
    if (stopDictationRef.current) {
      stopDictationRef.current();
      stopDictationRef.current = null;
    }
    setIsRecording(false);
    setInterimText('');
  }, []);

  useEffect(() => {
    return () => {
      stopMic();
      stopCourtroomNarration();
      stopCourtroomMusic();
    };
  }, [stopMic]);

  const fetchMatchSync = useCallback(async () => {
    try {
      const res = await apiRequest<MatchSyncResponse>(`/api/match/${matchId}/sync`);
      setData(res);
      setClockOffsetMs(res.serverNow - Date.now());
      setError('');
      if (res.match.status === 'FINISHED') {
        void refreshMe();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al sincronizar sala.');
    }
  }, [matchId, refreshMe]);

  useEffect(() => {
    void fetchMatchSync();
    const timer = window.setInterval(() => {
      void fetchMatchSync();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [fetchMatchSync]);

  // Auto-scroll inner transcript container when messages change
  const msgCount = data?.messages.length ?? 0;
  useEffect(() => {
    const el = transcriptContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [msgCount]);

  const audioStage: AudioStage | 'off' = !data
    ? 'off'
    : data.match.status === 'ACTIVE' && data.match.current_phase === 1
    ? 'narration'
    : data.match.status === 'ACTIVE' || data.match.status === 'DELIBERATING'
    ? 'debate'
    : data.match.status === 'FINISHED'
    ? 'verdict'
    : 'off';

  // Reactive stage-aware music sync (narration -> lower debate -> normal verdict)
  useEffect(() => {
    if (!data?.settings) return;
    let cancelled = false;
    let unlockHandler: (() => void) | null = null;

    const runSync = async () => {
      const res = await syncCourtroomStageAudio({
        userEnabled: musicEnabled,
        stage: audioStage,
        settings: data.settings,
      });
      if (cancelled) return;
      setMusicActive(res.active);
      if (res.blocked && musicEnabled && audioStage !== 'off' && data.settings.music_enabled === 1) {
        unlockHandler = () => {
          void syncCourtroomStageAudio({
            userEnabled: musicEnabled,
            stage: audioStage,
            settings: data.settings,
          }).then((r2) => {
            if (!cancelled) setMusicActive(r2.active);
          });
        };
        window.addEventListener('pointerdown', unlockHandler, { once: true });
      }
    };

    void runSync();
    return () => {
      cancelled = true;
      if (unlockHandler) {
        window.removeEventListener('pointerdown', unlockHandler);
      }
    };
  }, [audioStage, data?.settings, musicEnabled]);

  // Trigger TTS narration (Rules + Controversial Case + Team Arguments) -> starts Opening Debate upon completion
  const triggerNarration = useCallback(
    (syncPayload: MatchSyncResponse, forceSpeak = false) => {
      if (!syncPayload.caseData || (narratorMuted && !forceSpeak)) return;
      const teamANames = syncPayload.participants
        .filter((p) => p.team === 'A')
        .map((p) => p.username)
        .join(' y ');
      const teamBNames = syncPayload.participants
        .filter((p) => p.team === 'B')
        .map((p) => p.username)
        .join(' y ');

      const rulesIntro =
        'Bienvenidos a IUS DEBATE PERÚ. Antes de empezar, estas son las reglas del debate: ' +
        'la audiencia tiene cinco fases con tiempo estricto en el reloj una vez iniciados los alegatos. ' +
        'Cuando el reloj llegue a cero, tu turno termina y se envía automáticamente. ' +
        'Cada participante puede usar hasta dos habilidades tácticas y el micrófono en vivo para dictar su postura.';

      const casePart =
        `Caso controversial de hoy: ${syncPayload.caseData.titulo}. ` +
        `${syncPayload.caseData.narracion_voz} ` +
        `Lo que ocurrió en este caso: ${syncPayload.caseData.contexto_hechos}`;

      const teamsPart =
        `Equipo A, postura A Favor, defendido por ${teamANames || 'la parte actora'}: ` +
        `${syncPayload.caseData.postura_a_favor} ` +
        `Equipo B, postura En Contra, defendido por ${teamBNames || 'la defensa'}: ` +
        `${syncPayload.caseData.postura_en_contra} ` +
        `Ahora sí, ¡que comience el debate! Iniciamos la etapa de apertura.`;

      const fullSpeech = `${rulesIntro} ${casePart} ${teamsPart}`;

      setIsNarrating(true);
      const started = speakCourtroomNarration(
        fullSpeech,
        () => {
          setIsNarrating(false);
          if (
            syncPayload.match.status === 'ACTIVE' &&
            syncPayload.match.current_phase === 1 &&
            syncPayload.match.host_user_id === user?.id &&
            !autoAdvanceSentRef.current
          ) {
            autoAdvanceSentRef.current = true;
            void apiRequest(`/api/match/${matchId}/advance-intro`, { method: 'POST' })
              .then(() => fetchMatchSync())
              .catch(() => {
                autoAdvanceSentRef.current = false;
              });
          }
        },
        () => {
          setIsNarrating(false);
        }
      );
      if (!started) {
        setIsNarrating(false);
      }
    },
    [fetchMatchSync, matchId, narratorMuted, user?.id]
  );

  // Trigger TTS narration for Final Verdict & Individual Participant Results
  const triggerVerdictNarration = useCallback(
    (syncPayload: MatchSyncResponse, forceSpeak = false) => {
      if (!syncPayload.verdictData || (narratorMuted && !forceSpeak)) return;
      const v = syncPayload.verdictData;

      const winnerText =
        v.winner_team === 'DRAW'
          ? 'El resultado oficial es un empate en sala.'
          : v.winner_team === 'A'
          ? 'El equipo ganador es el Equipo A, postura A Favor.'
          : 'El equipo ganador es el Equipo B, postura En Contra.';

      const scoreText = `Puntaje final: Equipo A obtuvo ${v.score_a} puntos sobre 100, y Equipo B obtuvo ${v.score_b} puntos sobre 100.`;

      const participantResults = syncPayload.participants
        .map((p) => {
          const teamLabel = p.team === 'A' ? 'Equipo A, A Favor' : 'Equipo B, En Contra';
          const deltaLabel =
            p.points_delta >= 0
              ? `ganó ${p.points_delta} puntos`
              : `perdió ${Math.abs(p.points_delta)} puntos`;
          return `Participante ${p.username}, del ${teamLabel}, ${deltaLabel} en el escalafón.`;
        })
        .join(' ');

      const verdictSpeech =
        `Atención en sala. El Tribunal Supremo ha dictado su veredicto final. ${winnerText} ${scoreText} ` +
        `Resultados por participante: ${participantResults} ` +
        `Resumen del fallo: ${v.resumen_fallo} Mejor argumento en sala: ${v.mejor_argumento}`;

      setIsNarrating(true);
      const started = speakCourtroomNarration(
        verdictSpeech,
        () => {
          setIsNarrating(false);
        },
        () => {
          setIsNarrating(false);
        }
      );
      if (!started) {
        setIsNarrating(false);
      }
    },
    [narratorMuted]
  );

  useEffect(() => {
    if (
      data &&
      data.match.status === 'ACTIVE' &&
      data.match.current_phase === 1 &&
      !hasAutoNarratedRef.current &&
      !narratorMuted
    ) {
      hasAutoNarratedRef.current = true;
      triggerNarration(data);
    }
  }, [data, narratorMuted, triggerNarration]);

  useEffect(() => {
    if (
      data &&
      data.match.status === 'FINISHED' &&
      data.verdictData &&
      !hasAutoNarratedVerdictRef.current &&
      !narratorMuted
    ) {
      hasAutoNarratedVerdictRef.current = true;
      triggerVerdictNarration(data);
    }
  }, [data, narratorMuted, triggerVerdictNarration]);

  // Strict local countdown + 00:00 auto-cutoff submission
  const myParticipant = data?.participants.find((p) => p.user_id === user?.id);
  const isMyTurn = Boolean(
    data &&
      data.match.status === 'ACTIVE' &&
      data.match.current_phase >= 2 &&
      data.match.current_phase <= 5 &&
      myParticipant &&
      myParticipant.team === data.match.current_turn_team
  );

  const sendMessage = useCallback(
    async (textToSend: string, wasCutOff: boolean) => {
      if (submittingMsg) return;
      setSubmittingMsg(true);
      setActionError('');
      stopMic();
      try {
        await apiRequest(`/api/match/${matchId}/message`, {
          method: 'POST',
          body: JSON.stringify({ content: textToSend, wasCutOff }),
        });
        setDraft('');
        setInterimText('');
        await fetchMatchSync();
      } catch (err) {
        if (!wasCutOff) {
          setActionError(
            err instanceof ApiError ? err.message : 'No se pudo enviar el alegato.'
          );
        }
      } finally {
        setSubmittingMsg(false);
      }
    },
    [fetchMatchSync, matchId, stopMic, submittingMsg]
  );

  useEffect(() => {
    if (!data || data.match.status !== 'ACTIVE' || !data.match.phase_ends_at) {
      setRemainingSec(0);
      return;
    }

    const phaseEndsAt = data.match.phase_ends_at;
    const turnKey = `${data.match.current_phase}-${data.match.turn_step}-${data.match.current_turn_team}`;

    const tick = () => {
      const serverNowApprox = Date.now() + clockOffsetMs;
      const msLeft = Math.max(0, phaseEndsAt - serverNowApprox);
      const secLeft = Math.ceil(msLeft / 1000);
      setRemainingSec(secLeft);

      if (msLeft <= 0 && isMyTurn && autoCutoffSentKeyRef.current !== turnKey) {
        autoCutoffSentKeyRef.current = turnKey;
        stopMic();
        const combined = `${draftRef.current} ${interimRef.current}`.trim();
        void sendMessage(combined, true);
      }
    };

    tick();
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [clockOffsetMs, data, isMyTurn, sendMessage, stopMic]);

  const handleToggleMic = () => {
    if (isRecording) {
      stopMic();
      return;
    }
    setActionError('');
    const stopper = startPeruvianSpeechDictation({
      onFinalText: (text) => {
        setDraft((prev) => (prev ? `${prev} ${text}` : text));
      },
      onInterimText: (interim) => {
        setInterimText(interim);
      },
      onError: (msg) => {
        setActionError(msg);
        setIsRecording(false);
      },
      onEnd: () => {
        setIsRecording(false);
        setInterimText('');
      },
    });
    if (stopper) {
      stopDictationRef.current = stopper;
      setIsRecording(true);
    }
  };

  const handleUseSkill = async (
    skillId: 'extension' | 'objection' | 'codes' | 'jurisprudence' | 'fallacy'
  ) => {
    setActionError('');
    const isPremiumSkill = ['codes', 'jurisprudence', 'fallacy'].includes(skillId);
    if (isPremiumSkill && user?.is_premium !== 1 && user?.role !== 'ADMIN') {
      onOpenPremium();
      return;
    }
    setRunningSkill(skillId);
    try {
      const res = await apiRequest<{ public: boolean; result: TacticalResult }>(
        `/api/match/${matchId}/skill`,
        {
          method: 'POST',
          body: JSON.stringify({ skillId }),
        }
      );
      if (!res.public) {
        setPrivateTactical(res.result);
      }
      await fetchMatchSync();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PREMIUM_REQUIRED') {
        onOpenPremium();
      } else {
        setActionError(
          err instanceof ApiError ? err.message : 'Error al ejecutar habilidad táctica.'
        );
      }
    } finally {
      setRunningSkill(null);
    }
  };

  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-16 text-center space-y-4">
        <p className="text-red-300 text-sm">{error}</p>
        <button
          type="button"
          onClick={() => onNavigate('/dashboard')}
          className="rounded-lg bg-[#d4af37] px-5 py-2 text-xs font-bold text-[#090d16] cursor-pointer"
        >
          Volver al Lobby Judicial
        </button>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="mx-auto max-w-[1440px] px-4 py-16 text-center">
        <p className="text-sm text-slate-400">Cargando expediente y sala de audiencias...</p>
      </main>
    );
  }

  const { match, caseData, verdictData, participants, messages } = data;
  const teamA = participants.filter((p) => p.team === 'A');
  const teamB = participants.filter((p) => p.team === 'B');
  const isHost = match.host_user_id === user?.id;
  const phaseInfo = PHASE_META.find((p) => p.phase === match.current_phase) ?? PHASE_META[0];
  const isUrgent = match.status === 'ACTIVE' && remainingSec > 0 && remainingSec <= 10;

  const formatClock = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const secs = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  return (
    <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-8 space-y-6">
      {/* Courtroom Header Strip */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <button
                type="button"
                onClick={() => onNavigate('/dashboard')}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Lobby</span>
              </button>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[#d4af37]">SALA {match.code}</span>
              <span aria-hidden="true">·</span>
              <span>{match.legal_branch}</span>
              <span aria-hidden="true">·</span>
              <span>{match.mode}</span>
            </div>
            <h1 className="font-judicial text-2xl sm:text-3xl font-bold text-white">
              {caseData?.titulo || match.case_title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 shrink-0">
            {((match.status === 'ACTIVE' && caseData) ||
              (match.status === 'FINISHED' && verdictData)) && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (isNarrating) {
                      stopCourtroomNarration();
                      setIsNarrating(false);
                      setNarratorMuted(true);
                    } else {
                      setNarratorMuted(false);
                      if (match.status === 'FINISHED') {
                        triggerVerdictNarration(data, true);
                      } else {
                        triggerNarration(data, true);
                      }
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-[#d4af37] cursor-pointer whitespace-nowrap"
                >
                  {isNarrating ? (
                    <>
                      <VolumeX className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
                      <span>Silenciar Narrador</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
                      <span>
                        {match.status === 'FINISHED' ? 'Narrar Veredicto' : 'Narrar Reglas y Caso'}
                      </span>
                    </>
                  )}
                </button>

                {data.settings.music_enabled === 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (musicEnabled) {
                        setMusicEnabled(false);
                        stopCourtroomMusic();
                        setMusicActive(false);
                      } else {
                        setMusicEnabled(true);
                        void syncCourtroomStageAudio({
                          userEnabled: true,
                          stage: audioStage,
                          settings: data.settings,
                        }).then((res) => setMusicActive(res.active));
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                      musicEnabled
                        ? musicActive
                          ? 'border-[#d4af37] bg-[#d4af37]/15 text-[#d4af37]'
                          : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-[#d4af37]'
                        : 'border-slate-800 bg-[#090d16] text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    <Music className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{musicEnabled ? 'Música: Activa' : 'Música: Off'}</span>
                  </button>
                )}
              </>
            )}

            {match.status === 'ACTIVE' && (
              match.current_phase === 1 || !match.phase_ends_at ? (
                <div className="flex items-center gap-2 rounded-lg border border-[#d4af37]/35 bg-[#090d16] px-3.5 py-2 text-xs font-semibold text-[#d4af37]">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                  <span>Sin reloj · Narrando caso</span>
                </div>
              ) : (
                <div
                  aria-live="polite"
                  className={`flex items-center gap-2 rounded-lg border px-3.5 py-2 font-mono text-base sm:text-lg font-bold tabular-nums transition-colors ${
                    isUrgent
                      ? 'timer-urgent'
                      : 'border-[#d4af37]/40 bg-[#090d16] text-[#d4af37]'
                  }`}
                >
                  <Clock className="h-4 w-4" aria-hidden="true" />
                  <span>{formatClock(remainingSec)}</span>
                </div>
              )
            )}
          </div>
        </div>

        {/* Phase Stepper */}
        {match.status !== 'WAITING' && (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-5 gap-2 border-t border-slate-800 pt-4">
            {PHASE_META.filter((p) => p.phase >= 1).map((p) => {
              const active = match.current_phase === p.phase && match.status === 'ACTIVE';
              const done = match.current_phase > p.phase || match.status === 'FINISHED';
              return (
                <div
                  key={p.phase}
                  className={`rounded-lg border px-3 py-2 text-xs transition-colors ${
                    active
                      ? 'border-[#d4af37] bg-[#d4af37]/10 text-white font-semibold'
                      : done
                      ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-300'
                      : 'border-slate-800 bg-[#090d16] text-slate-500'
                  }`}
                >
                  <span className="font-mono mr-1.5">{p.phase}.</span>
                  <span>{p.shortTitle}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {actionError && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/50 bg-red-950/50 px-4 py-3 text-xs text-red-200"
        >
          {actionError}
        </div>
      )}

      {/* WAITING ROOM STATE */}
      {match.status === 'WAITING' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-judicial text-2xl font-bold text-white">
                  Sala de Espera · Preparación de Estrado
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Comparte el código de sala para que ingresen tus rivales o co-litigantes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(match.code);
                  setCopiedCode(true);
                  window.setTimeout(() => setCopiedCode(false), 2000);
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-[#d4af37]/40 bg-[#090d16] px-4 py-2 font-mono text-sm font-bold text-[#d4af37] hover:border-[#d4af37] cursor-pointer"
              >
                <span>{match.code}</span>
                {copiedCode ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>

            {caseData && (
              <div className="space-y-3 border-t border-slate-800 pt-4">
                <p className="text-xs font-semibold text-[#d4af37]">
                  Vista Previa del Expediente Asignado
                </p>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {caseData.contexto_hechos}
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400 pt-1">
                  {caseData.leyes_en_conflicto.map((law) => (
                    <span key={law}>· {law}</span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-5">
            <h2 className="font-judicial text-2xl font-bold text-white">
              Partes Procesales ({match.mode})
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-lg border border-emerald-500/30 bg-[#090d16] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-emerald-400">EQUIPO A · A FAVOR</span>
                  {myParticipant?.team !== 'A' && (
                    <button
                      type="button"
                      onClick={() =>
                        apiRequest(`/api/matches/${matchId}/switch-team`, {
                          method: 'POST',
                          body: JSON.stringify({ team: 'A' }),
                        })
                          .then(() => fetchMatchSync())
                          .catch((e) => setActionError(e.message))
                      }
                      className="text-[11px] font-semibold text-[#d4af37] hover:underline cursor-pointer"
                    >
                      Cambiar aquí
                    </button>
                  )}
                </div>
                {teamA.length === 0 ? (
                  <p className="text-xs text-slate-500">Esperando litigante...</p>
                ) : (
                  teamA.map((p) => (
                    <div key={p.id} className="text-xs">
                      <p className="font-semibold text-white">@{p.username}</p>
                      <p className="text-slate-400">{p.rank_title}</p>
                    </div>
                  ))
                )}
              </div>

              <div className="rounded-lg border border-amber-500/30 bg-[#090d16] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-amber-400">EQUIPO B · EN CONTRA</span>
                  {myParticipant?.team !== 'B' && (
                    <button
                      type="button"
                      onClick={() =>
                        apiRequest(`/api/matches/${matchId}/switch-team`, {
                          method: 'POST',
                          body: JSON.stringify({ team: 'B' }),
                        })
                          .then(() => fetchMatchSync())
                          .catch((e) => setActionError(e.message))
                      }
                      className="text-[11px] font-semibold text-[#d4af37] hover:underline cursor-pointer"
                    >
                      Cambiar aquí
                    </button>
                  )}
                </div>
                {teamB.length === 0 ? (
                  <p className="text-xs text-slate-500">Esperando defensa...</p>
                ) : (
                  teamB.map((p) => (
                    <div key={p.id} className="text-xs">
                      <p className="font-semibold text-white">@{p.username}</p>
                      <p className="text-slate-400">{p.rank_title}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

            {isHost ? (
              <button
                type="button"
                disabled={teamA.length === 0 || teamB.length === 0}
                onClick={() =>
                  apiRequest(`/api/matches/${matchId}/start`, { method: 'POST' })
                    .then(() => fetchMatchSync())
                    .catch((e) => setActionError(e.message))
                }
                className="w-full rounded-lg bg-[#d4af37] py-3 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {teamA.length === 0 || teamB.length === 0
                  ? 'Esperando a que ambos equipos tengan al menos 1 litigante'
                  : 'Instalar Audiencia e Iniciar Juicio'}
              </button>
            ) : (
              <p className="text-center text-xs text-slate-400">
                Esperando a que el anfitrión instale la audiencia...
              </p>
            )}
          </div>
        </section>
      )}

      {/* ACTIVE COURTROOM STATE */}
      {match.status === 'ACTIVE' && caseData && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 4 Columns: Case Dossier & Teams */}
          <aside className="lg:col-span-4 space-y-5">
            <div className="rounded-xl border border-slate-800 bg-[#0e1525] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-judicial text-xl font-bold text-white">
                  Expediente Judicial
                </h2>
                <Scale className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
              </div>

              <p className="text-xs leading-relaxed text-slate-300">
                {caseData.contexto_hechos}
              </p>

              <div className="space-y-3 border-t border-slate-800 pt-3 text-xs">
                <div>
                  <p className="font-bold text-emerald-400">
                    Qué argumenta el Equipo A · A Favor ({teamA.map((p) => `@${p.username}`).join(', ')})
                  </p>
                  <p className="mt-1 text-slate-300 leading-relaxed">
                    {caseData.postura_a_favor}
                  </p>
                </div>
                <div>
                  <p className="font-bold text-amber-400">
                    Qué argumenta el Equipo B · En Contra ({teamB.map((p) => `@${p.username}`).join(', ')})
                  </p>
                  <p className="mt-1 text-slate-300 leading-relaxed">
                    {caseData.postura_en_contra}
                  </p>
                </div>
              </div>

              <div className="border-t border-slate-800 pt-3">
                <p className="text-xs font-semibold text-[#d4af37] mb-1.5">
                  Leyes y Normas en Conflicto
                </p>
                <ul className="space-y-1 text-xs text-slate-300">
                  {caseData.leyes_en_conflicto.map((law) => (
                    <li key={law}>· {law}</li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Tactical Skills Deck */}
            <div className="rounded-xl border border-slate-800 bg-[#0e1525] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-judicial text-xl font-bold text-white">
                  Habilidades Tácticas
                </h2>
                <span className="font-mono text-xs text-[#d4af37] tabular-nums">
                  {myParticipant?.skills_used ?? 0} / 2 usadas
                </span>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={
                    runningSkill !== null || (myParticipant?.skills_used ?? 0) >= 2
                  }
                  onClick={() => handleUseSkill('extension')}
                  className="w-full flex items-center justify-between rounded-lg border border-slate-700 bg-[#090d16] px-3.5 py-2.5 text-left text-xs hover:border-[#d4af37] disabled:opacity-50 cursor-pointer"
                >
                  <span className="flex items-center gap-2 font-semibold text-white">
                    <Clock className="h-3.5 w-3.5 text-[#d4af37]" aria-hidden="true" />
                    <span>Prórroga (+20s)</span>
                  </span>
                  <span className="text-emerald-400">Gratis</span>
                </button>

                <button
                  type="button"
                  disabled={
                    runningSkill !== null || (myParticipant?.skills_used ?? 0) >= 2
                  }
                  onClick={() => handleUseSkill('objection')}
                  className="w-full flex items-center justify-between rounded-lg border border-slate-700 bg-[#090d16] px-3.5 py-2.5 text-left text-xs hover:border-[#d4af37] disabled:opacity-50 cursor-pointer"
                >
                  <span className="flex items-center gap-2 font-semibold text-white">
                    <Gavel className="h-3.5 w-3.5 text-[#d4af37]" aria-hidden="true" />
                    <span>Objeción Relámpago</span>
                  </span>
                  <span className="text-emerald-400">Gratis</span>
                </button>

                {[
                  {
                    id: 'codes' as const,
                    label: 'Asistente de Códigos del Perú',
                    icon: BookOpen,
                  },
                  {
                    id: 'jurisprudence' as const,
                    label: 'Jurisprudencia Vinculante',
                    icon: Scale,
                  },
                  {
                    id: 'fallacy' as const,
                    label: 'Detector de Falacias',
                    icon: ShieldAlert,
                  },
                ].map((skill) => {
                  const Icon = skill.icon;
                  const unlocked = user?.is_premium === 1 || user?.role === 'ADMIN';
                  return (
                    <button
                      key={skill.id}
                      type="button"
                      disabled={
                        runningSkill !== null ||
                        (unlocked && (myParticipant?.skills_used ?? 0) >= 2)
                      }
                      onClick={() => handleUseSkill(skill.id)}
                      className="w-full flex items-center justify-between rounded-lg border border-[#d4af37]/30 bg-[#090d16] px-3.5 py-2.5 text-left text-xs hover:border-[#d4af37] disabled:opacity-50 cursor-pointer"
                    >
                      <span className="flex items-center gap-2 font-semibold text-white">
                        <Icon className="h-3.5 w-3.5 text-[#d4af37]" aria-hidden="true" />
                        <span>{skill.label}</span>
                      </span>
                      {unlocked ? (
                        <Crown className="h-3.5 w-3.5 text-[#d4af37]" aria-hidden="true" />
                      ) : (
                        <Lock className="h-3.5 w-3.5 text-[#d4af37]" aria-label="Requiere Premium" />
                      )}
                    </button>
                  );
                })}
              </div>

              {runningSkill && (
                <p className="text-xs text-[#d4af37]">Consultando al asesor jurídico IA...</p>
              )}

              {privateTactical && (
                <div className="rounded-lg border border-[#d4af37]/50 bg-[#121a2d] p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#d4af37]">
                      {privateTactical.titulo_tactico}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPrivateTactical(null)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      Cerrar
                    </button>
                  </div>
                  <p className="text-slate-200 leading-relaxed">{privateTactical.analisis}</p>
                  <p className="text-emerald-300 font-medium">
                    Sugerencia: {privateTactical.recomendacion}
                  </p>
                </div>
              )}
            </div>
          </aside>

          {/* Right 8 Columns: Active Phase Banner, Transcript & Voice/Text Deck */}
          <section className="lg:col-span-8 flex flex-col rounded-xl border border-slate-800 bg-[#0e1525] overflow-hidden">
            {/* Current Phase & Turn Banner */}
            <div className="border-b border-slate-800 bg-[#131c31] px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#d4af37]">
                  Fase {match.current_phase}: {phaseInfo.title}
                </p>
                <p className="text-xs text-slate-300 mt-0.5">{phaseInfo.description}</p>
              </div>

              {match.current_phase === 1 && isHost ? (
                <button
                  type="button"
                  onClick={() =>
                    apiRequest(`/api/match/${matchId}/advance-intro`, { method: 'POST' })
                      .then(() => fetchMatchSync())
                      .catch((e) => setActionError(e.message))
                  }
                  className="rounded-lg bg-[#d4af37] px-4 py-2 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Iniciar Alegatos Ahora
                </button>
              ) : (
                <div className="text-xs font-semibold whitespace-nowrap shrink-0">
                  {match.current_turn_team === 'ALL' ? (
                    <span className="text-slate-300">Lectura conjunta</span>
                  ) : isMyTurn ? (
                    <span className="text-emerald-400">TU TURNO · Equipo {myParticipant?.team}</span>
                  ) : (
                    <span className="text-amber-300">
                      Turno del Equipo {match.current_turn_team}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Judge Flash Question Spotlight in Phase 4 */}
            {match.judge_question && match.current_phase >= 4 && (
              <div className="border-b border-[#d4af37]/30 bg-[#1a2238] px-6 py-4">
                <p className="text-xs font-bold text-[#d4af37] flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>PREGUNTA RELÁMPAGO DEL JUEZ SUPREMO IA</span>
                </p>
                <p className="mt-1 text-sm font-medium text-white leading-relaxed">
                  {match.judge_question}
                </p>
              </div>
            )}

            {/* Transcript Feed */}
            <div
              ref={transcriptContainerRef}
              className="flex-1 min-h-[340px] max-h-[500px] overflow-y-auto p-6 space-y-4 bg-[#090d16]/50"
            >
              {messages.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <Gavel className="mx-auto h-6 w-6 text-slate-600" aria-hidden="true" />
                  <p className="text-sm text-slate-400">
                    La transcripción oficial de la audiencia aparecerá aquí.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isJudge = msg.team === 'JUDGE';
                  const isTeamA = msg.team === 'A';
                  return (
                    <div
                      key={msg.id}
                      className={`rounded-xl border p-4 space-y-1.5 ${
                        isJudge
                          ? 'border-[#d4af37]/40 bg-[#151c2e]'
                          : isTeamA
                          ? 'border-emerald-500/30 bg-[#0d1921]'
                          : 'border-amber-500/30 bg-[#1a1614]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span
                          className={`font-semibold ${
                            isJudge
                              ? 'text-[#d4af37]'
                              : isTeamA
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                          }`}
                        >
                          {msg.sender_name}
                          {!isJudge && ` · Equipo ${msg.team}`}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          Fase {msg.phase}
                          {msg.was_cut_off === 1 ? ' · Corte automático por tiempo' : ''}
                        </span>
                      </div>
                      <p className="text-sm text-slate-100 leading-relaxed whitespace-pre-wrap">
                        {msg.content}
                      </p>
                    </div>
                  );
                })
              )}
            </div>

            {/* Hybrid Voice + Text Input Deck */}
            <div className="border-t border-slate-800 bg-[#0e1525] p-5 space-y-3">
              {match.current_phase === 1 ? (
                <p className="text-center text-xs text-slate-400 py-2">
                  Escucha con atención las reglas, el caso y la postura de cada equipo. La etapa de apertura con su reloj predeterminado comenzará en cuanto termine de explicar el narrador.
                </p>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = `${draft} ${interimText}`.trim();
                    if (text && isMyTurn) void sendMessage(text, false);
                  }}
                  className="space-y-3"
                >
                  <div className="flex flex-col sm:flex-row gap-3 items-stretch">
                    <button
                      type="button"
                      disabled={!isMyTurn || submittingMsg || !isSpeechRecognitionSupported()}
                      onClick={handleToggleMic}
                      aria-label={
                        isRecording
                          ? 'Detener dictado por voz'
                          : 'Activar micrófono en vivo es-PE'
                      }
                      className={`flex items-center justify-center gap-2 rounded-xl border px-5 py-3 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 ${
                        isRecording
                          ? 'border-red-500 bg-red-600 text-white'
                          : 'border-[#d4af37]/60 bg-[#090d16] text-[#d4af37] hover:bg-[#d4af37]/10'
                      }`}
                    >
                      {isRecording ? (
                        <>
                          <MicOff className="h-5 w-5" aria-hidden="true" />
                          <span>Detener Voz</span>
                        </>
                      ) : (
                        <>
                          <Mic className="h-5 w-5" aria-hidden="true" />
                          <span>Dictar por Voz</span>
                        </>
                      )}
                    </button>

                    <div className="flex-1">
                      <label htmlFor="argument-input" className="sr-only">
                        Tu alegato jurídico
                      </label>
                      <textarea
                        id="argument-input"
                        rows={3}
                        disabled={!isMyTurn || submittingMsg}
                        value={
                          interimText ? `${draft}${draft ? ' ' : ''}${interimText}` : draft
                        }
                        onChange={(e) => {
                          setInterimText('');
                          setDraft(e.target.value);
                        }}
                        placeholder={
                          isMyTurn
                            ? 'Dicta con el micrófono o redacta tu fundamento jurídico aquí...'
                            : `Espera el turno del Equipo ${match.current_turn_team} para intervenir...`
                        }
                        className="w-full rounded-xl border border-slate-700 bg-[#090d16] px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none disabled:opacity-50"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={
                        !isMyTurn || submittingMsg || !`${draft} ${interimText}`.trim()
                      }
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#d4af37] px-5 py-3 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Send className="h-4 w-4" aria-hidden="true" />
                      <span>{submittingMsg ? 'Enviando...' : 'Presentar Alegato'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </section>
        </div>
      )}

      {/* DELIBERATING STATE */}
      {match.status === 'DELIBERATING' && (
        <section className="rounded-xl border border-[#d4af37]/40 bg-[#0e1525] p-10 text-center space-y-4">
          <Gavel className="mx-auto h-10 w-10 text-[#d4af37]" aria-hidden="true" />
          <h2 className="font-judicial text-3xl font-bold text-white">
            El Tribunal Supremo está deliberando el fallo...
          </h2>
          <p className="text-sm text-slate-300 max-w-xl mx-auto">
            Evaluando la solidez normativa, refutación en sala y respuesta a la pregunta relámpago.
          </p>
        </section>
      )}

      {/* FINISHED VERDICT STATE */}
      {match.status === 'FINISHED' && verdictData && (
        <section className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 overflow-hidden rounded-xl border border-[#d4af37]/40 bg-[#0e1525]">
            <div className="lg:col-span-5 relative min-h-[260px]">
              <img
                src="/src/assets/images/judge_ai_bench_1797299865027.jpg"
                alt="Estrado del Juez Supremo con mazo judicial"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#090d16]/90 via-[#090d16]/30 to-transparent" />
              <div className="absolute bottom-6 left-6 right-6 space-y-1">
                <p className="text-xs font-bold text-[#d4af37]">SENTENCIA MOTIVADA DEL TRIBUNAL</p>
                <h2 className="font-judicial text-3xl font-bold text-white">
                  {verdictData.winner_team === 'DRAW'
                    ? 'Empate Técnico en Sala'
                    : verdictData.winner_team === 'A'
                    ? 'Victoria del Equipo A (A Favor)'
                    : 'Victoria del Equipo B (En Contra)'}
                </h2>
              </div>
            </div>

            <div className="lg:col-span-7 p-6 sm:p-8 space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <div className="rounded-lg border border-emerald-500/30 bg-[#090d16] p-4">
                  <p className="text-xs text-emerald-400 font-semibold">Puntaje Equipo A</p>
                  <p className="font-mono text-3xl font-bold text-white tabular-nums mt-1">
                    {verdictData.score_a}/100
                  </p>
                </div>
                <div className="rounded-lg border border-amber-500/30 bg-[#090d16] p-4">
                  <p className="text-xs text-amber-400 font-semibold">Puntaje Equipo B</p>
                  <p className="font-mono text-3xl font-bold text-white tabular-nums mt-1">
                    {verdictData.score_b}/100
                  </p>
                </div>
              </div>

              <div className="space-y-3 text-sm text-slate-300 leading-relaxed">
                <div>
                  <h3 className="text-xs font-bold text-[#d4af37] mb-1">Resumen del Fallo</h3>
                  <p>{verdictData.resumen_fallo}</p>
                </div>
                <div>
                  <h3 className="text-xs font-bold text-[#d4af37] mb-1">Fundamento Jurídico</h3>
                  <p>{verdictData.fundamento_juridico}</p>
                </div>
                <div>
                  <h3 className="text-xs font-bold text-[#d4af37] mb-1">Mejor Argumento en Sala</h3>
                  <p>{verdictData.mejor_argumento}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-800 pt-4 text-xs">
                <div>
                  <p className="font-bold text-emerald-400 mb-1">Fortalezas Equipo A</p>
                  <p className="text-slate-300 leading-relaxed">{verdictData.fortalezas_a}</p>
                </div>
                <div>
                  <p className="font-bold text-amber-400 mb-1">Fortalezas Equipo B</p>
                  <p className="text-slate-300 leading-relaxed">{verdictData.fortalezas_b}</p>
                </div>
              </div>

              {/* Individual Participant Results */}
              <div className="border-t border-slate-800 pt-4 space-y-2.5">
                <p className="text-xs font-bold text-[#d4af37]">Resultados por Participante</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {participants.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#090d16] px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate">@{p.username}</p>
                        <p className="text-[11px] text-slate-400">
                          Equipo {p.team} ({p.team === 'A' ? 'A Favor' : 'En Contra'})
                        </p>
                      </div>
                      <span
                        className={`font-mono font-bold tabular-nums shrink-0 ${
                          p.points_delta >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {p.points_delta >= 0 ? `+${p.points_delta}` : p.points_delta} pts
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {myParticipant && (
                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 pt-4">
                  <p className="text-sm font-semibold text-white">
                    Tu resultado en escalafón:{' '}
                    <span
                      className={`font-mono tabular-nums ${
                        myParticipant.points_delta >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {myParticipant.points_delta >= 0
                        ? `+${myParticipant.points_delta}`
                        : myParticipant.points_delta}{' '}
                      pts
                    </span>
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        if (isNarrating) {
                          stopCourtroomNarration();
                          setIsNarrating(false);
                          setNarratorMuted(true);
                        } else {
                          setNarratorMuted(false);
                          triggerVerdictNarration(data, true);
                        }
                      }}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:border-[#d4af37] cursor-pointer"
                    >
                      {isNarrating ? (
                        <>
                          <VolumeX className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
                          <span>Silenciar Veredicto</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
                          <span>Narrar Veredicto</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('/dashboard')}
                      className="rounded-lg bg-[#d4af37] px-5 py-2.5 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] cursor-pointer"
                    >
                      Volver al Lobby Judicial
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
