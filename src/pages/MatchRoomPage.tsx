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
  Play,
  Scale,
  Send,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { stopCourtroomMusic, syncCourtroomStageAudio } from '../lib/audio';
import {
  isSpeechRecognitionSupported,
  speakCourtroomNarration,
  startPeruvianSpeechDictation,
  stopCourtroomNarration,
} from '../lib/speech';
import {
  advancePhase1ToOpening,
  applyTimeExtensionSkill,
  cancelMatchRoom,
  claimMyMatchPoints,
  completeTurnNarration,
  finalizeDeliberatingMatch,
  runTacticalSkillAi,
  startMatchPhase1,
  subscribeMatchRoom,
  submitDebateArgument,
  switchMatchTeam,
  syncEventBracketFromFinishedMatch,
} from '../lib/store';
import {
  MAX_SKILLS_PER_DEBATE,
  PHASE_META,
  getDesignatedSpeakerForTurn,
  type AudioStage,
  type GameSettings,
} from '../shared/rules';
import type {
  CaseData,
  MatchMessage,
  MatchParticipant,
  MatchRoomState,
  VerdictData,
} from '../types';

interface MatchRoomPageProps {
  matchId: string;
  onNavigate: (path: string) => void;
  onOpenPremium: () => void;
}

interface TacticalResult {
  titulo_tactico: string;
  analisis: string;
  recomendacion: string;
  objecion_procede?: boolean;
}

interface RoomSyncBundle {
  match: MatchRoomState;
  caseData: CaseData | null;
  verdictData: VerdictData | null;
  participants: MatchParticipant[];
  messages: MatchMessage[];
  settings: GameSettings;
}

export function MatchRoomPage({
  matchId,
  onNavigate,
  onOpenPremium,
}: MatchRoomPageProps) {
  const { user, setUser } = useAuth();
  const [data, setData] = useState<RoomSyncBundle | null>(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  // Timer & auto-cutoff
  const [remainingSec, setRemainingSec] = useState<number>(0);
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
  const [turnNarrationFallback, setTurnNarrationFallback] = useState(false);
  const [unlockingTurn, setUnlockingTurn] = useState(false);
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [musicActive, setMusicActive] = useState(false);

  const hasAutoNarratedPhase1Ref = useRef(false);
  const hasAutoNarratedVerdictRef = useRef(false);
  const autoAdvancePhase1SentRef = useRef(false);
  const narratedTurnMsgRef = useRef<string>('');
  const unlockedTurnMsgRef = useRef<string>('');
  const finalizeSentRef = useRef<string>('');
  const pointsClaimedRef = useRef<string>('');
  const eventBracketSyncedRef = useRef<string>('');
  const latestDataRef = useRef<RoomSyncBundle | null>(null);
  latestDataRef.current = data;

  // Tactical skills & Room cancellation
  const [runningSkill, setRunningSkill] = useState<string | null>(null);
  const [privateTactical, setPrivateTactical] = useState<TacticalResult | null>(null);
  const [confirmCancelRoom, setConfirmCancelRoom] = useState(false);
  const [cancellingRoom, setCancellingRoom] = useState(false);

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

  // Reset room-level locks when switching matchId
  useEffect(() => {
    hasAutoNarratedPhase1Ref.current = false;
    hasAutoNarratedVerdictRef.current = false;
    autoAdvancePhase1SentRef.current = false;
    narratedTurnMsgRef.current = '';
    unlockedTurnMsgRef.current = '';
    autoCutoffSentKeyRef.current = '';
    finalizeSentRef.current = '';
    pointsClaimedRef.current = '';
    eventBracketSyncedRef.current = '';
    setTurnNarrationFallback(false);
    setPrivateTactical(null);
  }, [matchId]);

  // Real-time Firestore courtroom subscription
  useEffect(() => {
    const unsub = subscribeMatchRoom(
      matchId,
      (syncPayload) => {
        setData(syncPayload);
        setError('');
      },
      (errMsg) => setError(errMsg)
    );
    return () => unsub();
  }, [matchId]);

  // Auto-scroll transcript container when new arguments arrive
  const msgCount = data?.messages.length ?? 0;
  useEffect(() => {
    const el = transcriptContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [msgCount]);

  useEffect(() => {
    if (data?.match.status === 'CANCELLED') {
      stopMic();
      stopCourtroomNarration();
      stopCourtroomMusic();
      setIsNarrating(false);
    }
  }, [data?.match.status, stopMic]);

  // Claim rank points and sync event bracket once match reaches FINISHED
  const myParticipant = data?.participants.find((p) => p.user_id === user?.id);
  const teamA = data ? data.participants.filter((p) => p.team === 'A') : [];
  const teamB = data ? data.participants.filter((p) => p.team === 'B') : [];
  const isHost = Boolean(data && data.match.host_user_id === user?.id);
  const canStartMatch = Boolean(
    data &&
      (isHost || data.match.match_kind === 'EVENT' || data.match.match_kind === 'RANDOM')
  );
  const designatedSpeakerId = data
    ? getDesignatedSpeakerForTurn({
        mode: data.match.mode,
        current_phase: data.match.current_phase,
        current_turn_team: data.match.current_turn_team,
        turn_step: data.match.turn_step,
        teamAIds: teamA.map((p) => p.user_id),
        teamBIds: teamB.map((p) => p.user_id),
      })
    : null;
  const designatedSpeakerName = designatedSpeakerId
    ? data?.participants.find((p) => p.user_id === designatedSpeakerId)?.username ?? ''
    : '';
  const isPrimarySpeaker = !designatedSpeakerId || designatedSpeakerId === user?.id;

  useEffect(() => {
    if (
      !data ||
      !user ||
      !myParticipant ||
      data.match.status !== 'FINISHED' ||
      myParticipant.points_applied ||
      pointsClaimedRef.current === data.match.id
    ) {
      return;
    }
    pointsClaimedRef.current = data.match.id;
    void claimMyMatchPoints(data.match.id, user, myParticipant)
      .then((updatedUser) => {
        setUser(updatedUser);
      })
      .catch(() => {
        pointsClaimedRef.current = '';
      });
  }, [data, myParticipant, setUser, user]);

  useEffect(() => {
    if (
      !data ||
      data.match.status !== 'FINISHED' ||
      data.match.match_kind !== 'EVENT' ||
      !data.match.event_id ||
      eventBracketSyncedRef.current === data.match.id
    ) {
      return;
    }
    eventBracketSyncedRef.current = data.match.id;
    const rawWinner = data.match.winner_team;
    const winnerTeam: 'A' | 'B' | 'DRAW' | null =
      rawWinner === 'A' || rawWinner === 'B' || rawWinner === 'DRAW' ? rawWinner : null;
    void syncEventBracketFromFinishedMatch({
      eventId: data.match.event_id,
      matchId: data.match.id,
      winnerTeam,
      verdictData: data.verdictData,
    });
  }, [data]);

  // Trigger AI Judge Verdict automatically when status reaches DELIBERATING
  useEffect(() => {
    if (
      !data ||
      !user ||
      data.match.status !== 'DELIBERATING' ||
      !data.caseData ||
      finalizeSentRef.current === data.match.id
    ) {
      return;
    }

    const isHostUser = data.match.host_user_id === user.id;
    const delayMs = isHostUser ? 150 : 2800;

    const timer = window.setTimeout(() => {
      if (finalizeSentRef.current === data.match.id || !data.caseData) return;
      finalizeSentRef.current = data.match.id;
      void finalizeDeliberatingMatch({
        matchId: data.match.id,
        caseData: data.caseData,
        messages: data.messages,
        participants: data.participants,
        settings: data.settings,
      }).catch((err) => {
        finalizeSentRef.current = '';
        setActionError(
          err instanceof Error ? err.message : 'No se pudo emitir la sentencia final.'
        );
      });
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [data, user]);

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

  // Phase 1 Narration (Rules + Controversial Case + Team Postures -> starts Phase 2 Opening Debate)
  const triggerPhase1Narration = useCallback(
    (syncPayload: RoomSyncBundle, forceSpeak = false) => {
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
        'Cuando alguien envíe su argumento, el tribunal lo leerá en voz alta antes de activar el reloj del siguiente equipo para que responda con orden. ' +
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
          const canAdvancePhase1 =
            syncPayload.match.host_user_id === user?.id ||
            syncPayload.match.match_kind === 'EVENT' ||
            syncPayload.match.match_kind === 'RANDOM';
          if (
            syncPayload.match.status === 'ACTIVE' &&
            syncPayload.match.current_phase === 1 &&
            canAdvancePhase1 &&
            !autoAdvancePhase1SentRef.current
          ) {
            autoAdvancePhase1SentRef.current = true;
            void advancePhase1ToOpening(
              syncPayload.match.id,
              syncPayload.settings.opening_sec
            ).catch(() => {
              autoAdvancePhase1SentRef.current = false;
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
    [narratorMuted, user?.id]
  );

  // Trigger TTS narration for Final Verdict & Individual Participant Results
  const triggerVerdictNarration = useCallback(
    (syncPayload: RoomSyncBundle, forceSpeak = false) => {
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
        () => setIsNarrating(false),
        () => setIsNarrating(false)
      );
      if (!started) {
        setIsNarrating(false);
      }
    },
    [narratorMuted]
  );

  // Helper to unlock the receiving player's countdown timer once turn narration finishes
  const handleUnlockTurnTimer = useCallback(
    async (targetMatchId: string, msgId: string, durationSec: number) => {
      if (!msgId || unlockedTurnMsgRef.current === msgId) return;
      unlockedTurnMsgRef.current = msgId;
      setUnlockingTurn(true);
      try {
        await completeTurnNarration(targetMatchId, durationSec);
        setTurnNarrationFallback(false);
      } catch (err) {
        unlockedTurnMsgRef.current = '';
        setActionError(
          err instanceof Error ? err.message : 'No se pudo activar el reloj del turno.'
        );
      } finally {
        setUnlockingTurn(false);
      }
    },
    []
  );

  // Trigger Turn Narration manually or automatically when awaiting_turn_narration is true
  const speakPendingTurnNarration = useCallback(
    (params: {
      matchId: string;
      msgId: string;
      text: string;
      durationSec: number;
      isReceiverTurn: boolean;
      forceSpeak?: boolean;
    }) => {
      if (!params.text) return;
      if (narratorMuted && !params.forceSpeak) return;

      setTurnNarrationFallback(false);
      setIsNarrating(true);
      const started = speakCourtroomNarration(
        params.text,
        () => {
          setIsNarrating(false);
          if (params.isReceiverTurn) {
            const mode = latestDataRef.current?.match.mode ?? '1v1';
            if (mode === '2v2' && !isPrimarySpeaker && !params.forceSpeak) {
              window.setTimeout(() => {
                const latest = latestDataRef.current;
                if (
                  latest &&
                  latest.match.id === params.matchId &&
                  latest.match.awaiting_turn_narration &&
                  latest.match.narration_message_id === params.msgId
                ) {
                  void handleUnlockTurnTimer(params.matchId, params.msgId, params.durationSec);
                }
              }, 2000);
            } else {
              void handleUnlockTurnTimer(params.matchId, params.msgId, params.durationSec);
            }
          }
        },
        () => {
          setIsNarrating(false);
          setTurnNarrationFallback(true);
        }
      );
      if (!started) {
        setIsNarrating(false);
        setTurnNarrationFallback(true);
      }
    },
    [handleUnlockTurnTimer, isPrimarySpeaker, narratorMuted]
  );

  // Auto-run Phase 1 narration
  useEffect(() => {
    if (
      data &&
      data.match.status === 'ACTIVE' &&
      data.match.current_phase === 1 &&
      !hasAutoNarratedPhase1Ref.current &&
      !narratorMuted
    ) {
      hasAutoNarratedPhase1Ref.current = true;
      triggerPhase1Narration(data);
    }
  }, [data, narratorMuted, triggerPhase1Narration]);

  // Auto-run Turn-by-Turn Opponent Narration in Phases 2–5 before unlocking the next clock
  useEffect(() => {
    if (!data) return;
    const { match } = data;
    if (
      match.status !== 'ACTIVE' ||
      match.current_phase < 2 ||
      !match.awaiting_turn_narration ||
      !match.narration_message_id
    ) {
      return;
    }

    if (narratedTurnMsgRef.current === match.narration_message_id) {
      return;
    }
    narratedTurnMsgRef.current = match.narration_message_id;

    const isReceiverTurn = Boolean(
      myParticipant && myParticipant.team === match.current_turn_team
    );

    if (narratorMuted) {
      if (isReceiverTurn) {
        const delayMs = match.mode === '2v2' && !isPrimarySpeaker ? 2000 : 500;
        const t = window.setTimeout(() => {
          const latest = latestDataRef.current;
          if (
            latest &&
            latest.match.id === match.id &&
            latest.match.awaiting_turn_narration &&
            latest.match.narration_message_id === match.narration_message_id
          ) {
            void handleUnlockTurnTimer(
              match.id,
              match.narration_message_id,
              match.narration_duration_sec
            );
          }
        }, delayMs);
        return () => window.clearTimeout(t);
      }
      return;
    }

    speakPendingTurnNarration({
      matchId: match.id,
      msgId: match.narration_message_id,
      text: match.narration_text,
      durationSec: match.narration_duration_sec,
      isReceiverTurn,
    });
  }, [data, handleUnlockTurnTimer, isPrimarySpeaker, myParticipant, narratorMuted, speakPendingTurnNarration]);

  // Auto-run Final Verdict Narration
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

  const isMyTurn = Boolean(
    data &&
      data.match.status === 'ACTIVE' &&
      data.match.current_phase >= 2 &&
      data.match.current_phase <= 5 &&
      myParticipant &&
      myParticipant.team === data.match.current_turn_team
  );

  const canRespondNow = Boolean(
    data &&
      isMyTurn &&
      !data.match.awaiting_turn_narration &&
      data.match.phase_ends_at !== null
  );

  const sendMessage = useCallback(
    async (textToSend: string, wasCutOff: boolean) => {
      if (submittingMsg || !data || !data.caseData || !user || !myParticipant) return;
      setSubmittingMsg(true);
      setActionError('');
      stopMic();
      try {
        await submitDebateArgument({
          match: data.match,
          caseData: data.caseData,
          sender: user,
          senderTeam: myParticipant.team,
          messages: data.messages,
          settings: data.settings,
          content: textToSend,
          wasCutOff,
        });
        setDraft('');
        setInterimText('');
      } catch (err) {
        if (!wasCutOff) {
          setActionError(
            err instanceof Error ? err.message : 'No se pudo enviar el alegato.'
          );
        }
      } finally {
        setSubmittingMsg(false);
      }
    },
    [data, myParticipant, stopMic, submittingMsg, user]
  );

  // Strict local countdown + 00:00 auto-cutoff (ONLY active after turn narration finishes)
  useEffect(() => {
    if (
      !data ||
      data.match.status !== 'ACTIVE' ||
      data.match.current_phase < 2 ||
      data.match.awaiting_turn_narration ||
      !data.match.phase_ends_at
    ) {
      setRemainingSec(0);
      return;
    }

    const phaseEndsAt = data.match.phase_ends_at;
    const matchMode = data.match.mode;
    const turnKey = `${data.match.current_phase}-${data.match.turn_step}-${data.match.current_turn_team}`;
    let backupTimeoutId: number | null = null;

    const tick = () => {
      const msLeft = Math.max(0, phaseEndsAt - Date.now());
      const secLeft = Math.ceil(msLeft / 1000);
      setRemainingSec(secLeft);

      if (msLeft <= 0 && canRespondNow && autoCutoffSentKeyRef.current !== turnKey) {
        autoCutoffSentKeyRef.current = turnKey;
        stopMic();
        const combined = `${draftRef.current} ${interimRef.current}`.trim();
        if (matchMode === '1v1' || isPrimarySpeaker) {
          void sendMessage(combined, true);
        } else {
          backupTimeoutId = window.setTimeout(() => {
            const latest = latestDataRef.current;
            if (!latest) return;
            const latestKey = `${latest.match.current_phase}-${latest.match.turn_step}-${latest.match.current_turn_team}`;
            if (
              latest.match.status === 'ACTIVE' &&
              latestKey === turnKey &&
              !latest.match.awaiting_turn_narration
            ) {
              void sendMessage(`${draftRef.current} ${interimRef.current}`.trim(), true);
            }
          }, 2500);
        }
      }
    };

    tick();
    const interval = window.setInterval(tick, 250);
    return () => {
      window.clearInterval(interval);
      if (backupTimeoutId !== null) window.clearTimeout(backupTimeoutId);
    };
  }, [canRespondNow, data, isPrimarySpeaker, sendMessage, stopMic]);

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
    if (!data || !data.caseData || !user || !myParticipant) return;
    setActionError('');
    const isPremiumSkill = ['codes', 'jurisprudence', 'fallacy'].includes(skillId);
    if (isPremiumSkill && user.is_premium !== 1 && user.role !== 'ADMIN') {
      onOpenPremium();
      return;
    }
    setRunningSkill(skillId);
    try {
      if (skillId === 'extension') {
        if (
          data.match.awaiting_turn_narration ||
          !data.match.phase_ends_at ||
          !isMyTurn
        ) {
          throw new Error('Solo puedes pedir prórroga mientras corre tu reloj de respuesta.');
        }
        await applyTimeExtensionSkill(
          data.match.id,
          user.id,
          data.match.phase_ends_at,
          myParticipant.skills_used
        );
      } else {
        const result = await runTacticalSkillAi({
          matchId: data.match.id,
          uid: user.id,
          currentSkillsUsed: myParticipant.skills_used,
          skillId,
          caseData: data.caseData,
          messages: data.messages,
          userTeam: myParticipant.team,
        });
        setPrivateTactical(result);
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Error al ejecutar habilidad táctica.'
      );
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
  const phaseInfo = PHASE_META.find((p) => p.phase === match.current_phase) ?? PHASE_META[0];
  const isUrgent =
    match.status === 'ACTIVE' &&
    !match.awaiting_turn_narration &&
    remainingSec > 0 &&
    remainingSec <= 10;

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
          <div className="min-w-0 space-y-1">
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
              {match.match_kind === 'EVENT' && (
                <span className="rounded border border-[#d4af37]/40 bg-[#d4af37]/15 px-2 py-0.5 text-[10px] font-bold text-[#d4af37]">
                  Evento Especial
                </span>
              )}
              {match.match_kind === 'RANDOM' && (
                <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                  Sala Aleatoria
                </span>
              )}
            </div>
            <h1 className="font-judicial text-2xl sm:text-3xl font-bold text-white break-words">
              {caseData?.titulo || match.case_title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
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
                      if (
                        match.status === 'ACTIVE' &&
                        match.current_phase >= 2 &&
                        match.awaiting_turn_narration &&
                        isMyTurn
                      ) {
                        void handleUnlockTurnTimer(
                          match.id,
                          match.narration_message_id,
                          match.narration_duration_sec
                        );
                      }
                    } else {
                      setNarratorMuted(false);
                      if (match.status === 'FINISHED') {
                        triggerVerdictNarration(data, true);
                      } else if (match.current_phase === 1) {
                        triggerPhase1Narration(data, true);
                      } else if (match.awaiting_turn_narration && match.narration_text) {
                        speakPendingTurnNarration({
                          matchId: match.id,
                          msgId: match.narration_message_id,
                          text: match.narration_text,
                          durationSec: match.narration_duration_sec,
                          isReceiverTurn: isMyTurn,
                          forceSpeak: true,
                        });
                      } else {
                        triggerPhase1Narration(data, true);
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
                        {match.status === 'FINISHED'
                          ? 'Narrar Veredicto'
                          : match.awaiting_turn_narration
                          ? 'Escuchar Alegato'
                          : 'Narrar Reglas y Caso'}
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

            {match.status === 'ACTIVE' &&
              (match.current_phase === 1 ? (
                <div className="flex items-center gap-2 rounded-lg border border-[#d4af37]/35 bg-[#090d16] px-3.5 py-2 text-xs font-semibold text-[#d4af37]">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                  <span>Sin reloj · Narrando caso</span>
                </div>
              ) : match.awaiting_turn_narration || !match.phase_ends_at ? (
                <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-[#090d16] px-3.5 py-2 text-xs font-semibold text-amber-300">
                  <Volume2 className="h-4 w-4 animate-pulse" aria-hidden="true" />
                  <span>Escuchando argumento · Reloj en espera</span>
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
              ))}

            {(match.status === 'WAITING' || match.status === 'ACTIVE') &&
              user &&
              (user.role === 'ADMIN' ||
                (match.match_kind !== 'EVENT' && Boolean(myParticipant))) &&
              (confirmCancelRoom ? (
                <div className="inline-flex items-center gap-2 rounded-lg border border-red-500/50 bg-red-950/50 px-2.5 py-1.5">
                  <button
                    type="button"
                    disabled={cancellingRoom}
                    onClick={async () => {
                      setCancellingRoom(true);
                      setActionError('');
                      try {
                        await cancelMatchRoom(match.id, user);
                        setConfirmCancelRoom(false);
                      } catch (err) {
                        setActionError(
                          err instanceof Error ? err.message : 'No se pudo cancelar la sala.'
                        );
                      } finally {
                        setCancellingRoom(false);
                      }
                    }}
                    className="rounded bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-500 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {cancellingRoom ? 'Cancelando...' : 'Sí, cancelar sala'}
                  </button>
                  <button
                    type="button"
                    disabled={cancellingRoom}
                    onClick={() => setConfirmCancelRoom(false)}
                    className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    Volver
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmCancelRoom(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs font-semibold text-red-300 hover:bg-red-950/60 cursor-pointer whitespace-nowrap"
                >
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cancelar Sala</span>
                </button>
              ))}
          </div>
        </div>

        {/* Phase Stepper */}
        {match.status !== 'WAITING' && match.status !== 'CANCELLED' && (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-5 gap-2 border-t border-slate-800 pt-4">
            {PHASE_META.filter((p) => p.phase >= 1).map((p) => {
              const active = match.current_phase === p.phase && match.status === 'ACTIVE';
              const done = match.current_phase > p.phase || match.status === 'FINISHED';
              return (
                <div
                  key={p.phase}
                  className={`rounded-lg border px-3 py-2 text-xs transition-colors ${
                    p.phase === 5 ? 'col-span-2 sm:col-span-1' : ''
                  } ${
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

      {/* CANCELLED ROOM STATE */}
      {match.status === 'CANCELLED' && (
        <section className="rounded-xl border border-red-500/40 bg-[#0e1525] p-10 text-center space-y-4">
          <XCircle className="mx-auto h-10 w-10 text-red-400" aria-hidden="true" />
          <h2 className="font-judicial text-3xl font-bold text-white">
            Sala Cancelada
          </h2>
          <p className="text-sm text-slate-300 max-w-lg mx-auto">
            Esta audiencia fue cancelada por desistimiento antes de dictarse sentencia. No se aplicaron descuentos ni puntos de escalafón.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            className="rounded-lg bg-[#d4af37] px-6 py-2.5 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] cursor-pointer"
          >
            Volver al Lobby Judicial
          </button>
        </section>
      )}

      {/* WAITING ROOM STATE */}
      {match.status === 'WAITING' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 min-w-0 rounded-xl border border-slate-800 bg-[#0e1525] p-5 sm:p-6 space-y-5">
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

          <div className="lg:col-span-5 min-w-0 rounded-xl border border-slate-800 bg-[#0e1525] p-5 sm:p-6 space-y-5">
            <h2 className="font-judicial text-2xl font-bold text-white">
              Partes Procesales ({match.mode})
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-lg border border-emerald-500/30 bg-[#090d16] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-emerald-400">EQUIPO A · A FAVOR</span>
                  {user && myParticipant?.team !== 'A' && (
                    <button
                      type="button"
                      onClick={() =>
                        switchMatchTeam(match.id, user.id, 'A').catch((e: Error) =>
                          setActionError(e.message)
                        )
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
                  {user && myParticipant?.team !== 'B' && (
                    <button
                      type="button"
                      onClick={() =>
                        switchMatchTeam(match.id, user.id, 'B').catch((e: Error) =>
                          setActionError(e.message)
                        )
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

            {canStartMatch ? (
              <button
                type="button"
                disabled={teamA.length === 0 || teamB.length === 0}
                onClick={() =>
                  startMatchPhase1(match.id).catch((e: Error) => setActionError(e.message))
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
          {/* Left 4 Columns: Case Dossier & Tactical Skills */}
          <aside className="lg:col-span-4 min-w-0 space-y-5">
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
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-judicial text-xl font-bold text-white">
                  Habilidades Tácticas
                </h2>
                <span className="font-mono text-xs text-[#d4af37] tabular-nums">
                  {myParticipant?.skills_used ?? 0} / {MAX_SKILLS_PER_DEBATE} · Recargadas
                </span>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={
                    runningSkill !== null ||
                    (myParticipant?.skills_used ?? 0) >= MAX_SKILLS_PER_DEBATE ||
                    !canRespondNow
                  }
                  onClick={() => handleUseSkill('extension')}
                  className="w-full flex items-center justify-between gap-2 rounded-lg border border-slate-700 bg-[#090d16] px-3.5 py-2.5 text-left text-xs hover:border-[#d4af37] disabled:opacity-50 cursor-pointer"
                >
                  <span className="flex items-center gap-2 font-semibold text-white min-w-0">
                    <Clock className="h-3.5 w-3.5 text-[#d4af37] shrink-0" aria-hidden="true" />
                    <span className="truncate">Prórroga (+20s)</span>
                  </span>
                  <span className="text-emerald-400 shrink-0">Gratis</span>
                </button>

                <button
                  type="button"
                  disabled={
                    runningSkill !== null ||
                    (myParticipant?.skills_used ?? 0) >= MAX_SKILLS_PER_DEBATE
                  }
                  onClick={() => handleUseSkill('objection')}
                  className="w-full flex items-center justify-between gap-2 rounded-lg border border-slate-700 bg-[#090d16] px-3.5 py-2.5 text-left text-xs hover:border-[#d4af37] disabled:opacity-50 cursor-pointer"
                >
                  <span className="flex items-center gap-2 font-semibold text-white min-w-0">
                    <Gavel className="h-3.5 w-3.5 text-[#d4af37] shrink-0" aria-hidden="true" />
                    <span className="truncate">Objeción Relámpago</span>
                  </span>
                  <span className="text-emerald-400 shrink-0">Gratis</span>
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
                        (unlocked &&
                          (myParticipant?.skills_used ?? 0) >= MAX_SKILLS_PER_DEBATE)
                      }
                      onClick={() => handleUseSkill(skill.id)}
                      className="w-full flex items-center justify-between gap-2 rounded-lg border border-[#d4af37]/30 bg-[#090d16] px-3.5 py-2.5 text-left text-xs hover:border-[#d4af37] disabled:opacity-50 cursor-pointer"
                    >
                      <span className="flex items-center gap-2 font-semibold text-white min-w-0">
                        <Icon className="h-3.5 w-3.5 text-[#d4af37] shrink-0" aria-hidden="true" />
                        <span className="truncate">{skill.label}</span>
                      </span>
                      {unlocked ? (
                        <Crown className="h-3.5 w-3.5 text-[#d4af37] shrink-0" aria-hidden="true" />
                      ) : (
                        <Lock className="h-3.5 w-3.5 text-[#d4af37] shrink-0" aria-label="Requiere Premium" />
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

          {/* Right 8 Columns: Active Phase Banner, Turn Narration Spotlight, Transcript & Voice/Text Deck */}
          <section className="lg:col-span-8 min-w-0 flex flex-col rounded-xl border border-slate-800 bg-[#0e1525] overflow-hidden">
            {/* Current Phase & Turn Banner */}
            <div className="border-b border-slate-800 bg-[#131c31] px-4 py-3.5 sm:px-6 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#d4af37]">
                  Fase {match.current_phase}: {phaseInfo.title}
                </p>
                <p className="text-xs text-slate-300 mt-0.5">{phaseInfo.description}</p>
              </div>

              {match.current_phase === 1 && canStartMatch ? (
                <button
                  type="button"
                  onClick={() =>
                    advancePhase1ToOpening(match.id, data.settings.opening_sec).catch(
                      (e: Error) => setActionError(e.message)
                    )
                  }
                  className="w-full sm:w-auto rounded-lg bg-[#d4af37] px-4 py-2 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Iniciar Alegatos Ahora
                </button>
              ) : (
                <div className="text-xs font-semibold text-left sm:text-right break-words sm:shrink-0">
                  {match.current_turn_team === 'ALL' ? (
                    <span className="text-slate-300">Lectura conjunta</span>
                  ) : match.awaiting_turn_narration ? (
                    <span className="text-amber-300">
                      Narrando argumento · Sigue Equipo {match.current_turn_team}
                    </span>
                  ) : isMyTurn ? (
                    <span className="text-emerald-400">
                      TU TURNO · Equipo {myParticipant?.team}
                      {match.mode === '2v2' && designatedSpeakerName
                        ? ` · Vocero: @${designatedSpeakerName}`
                        : ''}
                    </span>
                  ) : (
                    <span className="text-amber-300">
                      Turno del Equipo {match.current_turn_team}
                      {match.mode === '2v2' && designatedSpeakerName
                        ? ` · Vocero: @${designatedSpeakerName}`
                        : ''}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Opponent Argument Voice Narration Spotlight (Phases 2-5 before timer begins) */}
            {match.current_phase >= 2 && match.awaiting_turn_narration && (
              <div className="border-b border-amber-500/40 bg-[#1a1810] px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-[#d4af37] flex items-center gap-2">
                    <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      Narrando lo que argumentó {match.narration_speaker_name || 'la contraparte'}
                    </span>
                  </p>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {turnNarrationFallback
                      ? 'Tu navegador bloqueó el audio automático. Pulsa reproducir para escucharlo o activa tu reloj cuando estés listo.'
                      : isMyTurn
                      ? `Escucha con atención sin perder tiempo de tu reloj. Al finalizar la lectura se activarán tus ${match.narration_duration_sec} segundos para responder.`
                      : `Esperando a que termine la narración para cederle el reloj al Equipo ${match.current_turn_team}.`}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setNarratorMuted(false);
                      speakPendingTurnNarration({
                        matchId: match.id,
                        msgId: match.narration_message_id,
                        text: match.narration_text,
                        durationSec: match.narration_duration_sec,
                        isReceiverTurn: isMyTurn,
                        forceSpeak: true,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-[#d4af37] cursor-pointer whitespace-nowrap"
                  >
                    <Play className="h-3.5 w-3.5 text-[#d4af37]" aria-hidden="true" />
                    <span>{isNarrating ? 'Reiniciar voz' : 'Reproducir audio'}</span>
                  </button>

                  {isMyTurn && (
                    <button
                      type="button"
                      disabled={unlockingTurn}
                      onClick={() => {
                        stopCourtroomNarration();
                        setIsNarrating(false);
                        void handleUnlockTurnTimer(
                          match.id,
                          match.narration_message_id,
                          match.narration_duration_sec
                        );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#d4af37] px-3.5 py-2 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{unlockingTurn ? 'Activando...' : 'Listo, activar mi reloj'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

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
              className="flex-1 min-h-[260px] sm:min-h-[340px] max-h-[55vh] sm:max-h-[500px] overflow-y-auto p-4 sm:p-6 space-y-4 bg-[#090d16]/50"
            >
              {messages.length === 0 ? (
                <div className="py-10 text-center space-y-2">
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
                      <p className="text-sm text-slate-100 leading-relaxed whitespace-pre-wrap break-words">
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
                    if (text && canRespondNow) void sendMessage(text, false);
                  }}
                  className="space-y-3"
                >
                  <div className="flex flex-col sm:flex-row gap-3 items-stretch">
                    <button
                      type="button"
                      disabled={!canRespondNow || submittingMsg || !isSpeechRecognitionSupported()}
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
                        disabled={!canRespondNow || submittingMsg}
                        value={
                          interimText ? `${draft}${draft ? ' ' : ''}${interimText}` : draft
                        }
                        onChange={(e) => {
                          setInterimText('');
                          setDraft(e.target.value);
                        }}
                        placeholder={
                          match.awaiting_turn_narration
                            ? 'Escucha la narración del argumento anterior antes de iniciar tu respuesta...'
                            : canRespondNow
                            ? 'Dicta con el micrófono o redacta tu fundamento jurídico aquí...'
                            : `Espera el turno del Equipo ${match.current_turn_team} para intervenir...`
                        }
                        className="w-full rounded-xl border border-slate-700 bg-[#090d16] px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none disabled:opacity-50"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={
                        !canRespondNow || submittingMsg || !`${draft} ${interimText}`.trim()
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
            <div className="lg:col-span-5 min-w-0 relative h-60 sm:h-72 lg:h-auto lg:min-h-[260px]">
              <img
                src="/src/assets/images/judge_ai_bench_1797299865027.jpg"
                alt="Estrado del Juez Supremo con mazo judicial"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#090d16]/90 via-[#090d16]/30 to-transparent" />
              <div className="absolute bottom-5 left-5 right-5 sm:bottom-6 sm:left-6 sm:right-6 space-y-1">
                <p className="text-xs font-bold text-[#d4af37]">SENTENCIA MOTIVADA DEL TRIBUNAL</p>
                <h2 className="font-judicial text-2xl sm:text-3xl font-bold text-white break-words">
                  {verdictData.winner_team === 'DRAW'
                    ? 'Empate Técnico en Sala'
                    : verdictData.winner_team === 'A'
                    ? 'Victoria del Equipo A (A Favor)'
                    : 'Victoria del Equipo B (En Contra)'}
                </h2>
              </div>
            </div>

            <div className="lg:col-span-7 min-w-0 p-5 sm:p-8 space-y-6">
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
                    {match.match_kind === 'EVENT' && (
                      <button
                        type="button"
                        onClick={() => onNavigate('/events')}
                        className="rounded-lg border border-[#d4af37]/50 bg-[#121a2d] px-5 py-2.5 text-xs font-bold text-[#d4af37] hover:border-[#d4af37] cursor-pointer"
                      >
                        Ver Tabla del Evento
                      </button>
                    )}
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
