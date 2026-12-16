import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BarChart3,
  Check,
  CheckCircle2,
  Crown,
  Eye,
  EyeOff,
  Megaphone,
  MessageCircle,
  MessageSquareWarning,
  Music,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Trophy,
  Upload,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { loadFirestoreTrackBlobUrl } from '../lib/audio';
import { speakCourtroomNarration, stopCourtroomNarration } from '../lib/speech';
import {
  adminCancelSpecialEvent,
  adminCreateOrUpdateSpecialEvent,
  adminDeleteFeedback,
  adminDeleteSpecialEvent,
  adminDeleteUserAccount,
  adminGenerateAiStrategicRound,
  adminGrantEventAccessByUsername,
  adminReviewFeedback,
  adminSendBroadcastAnnouncement,
  adminSetEventRegistrationStatus,
  adminSyncAndAdvanceOrCrownEvent,
  adminToggleSpecialEventActive,
  adminUpdateUserFlags,
  adminUpdateUserScore,
  clearStageAudioTrack,
  fetchAdminOverview,
  requestAdminAnalyticsInsight,
  subscribeAllFeedback,
  subscribeEventDetails,
  subscribeRecentAnnouncements,
  subscribeSpecialEvents,
  updateGlobalSettings,
  uploadStageAudioTrack,
  type AdminMatchRow,
  type AdminUserRow,
} from '../lib/store';
import {
  buildAdminPlatformAnalytics,
  LEGAL_BRANCHES,
  validateWhatsAppGroupUrl,
  type AudioStage,
  type GameSettings,
  type LegalBranch,
  type SpecialEventComplexity,
} from '../shared/rules';
import type {
  AdminAnalyticsIdea,
  AdminAnalyticsInsight,
  AdminAnnouncement,
  EventBracketMatch,
  EventRegistration,
  FeedbackItem,
  SpecialEvent,
} from '../types';

interface AdminOverviewResponse {
  settings: GameSettings;
  users: AdminUserRow[];
  matches: AdminMatchRow[];
}

interface AdminPageProps {
  onNavigate: (path: string) => void;
}

function StageAudioPreview({ trackId, mime }: { trackId: string; mime: string }) {
  const [blobUrl, setBlobUrl] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (!trackId) {
      setBlobUrl('');
      return;
    }
    void loadFirestoreTrackBlobUrl(trackId, mime)
      .then((url) => {
        if (!cancelled) setBlobUrl(url);
      })
      .catch(() => {
        if (!cancelled) setBlobUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [mime, trackId]);

  if (!trackId) return null;
  if (!blobUrl) {
    return <p className="text-[11px] text-slate-400">Cargando vista previa de audio...</p>;
  }
  return <audio controls preload="none" src={blobUrl} className="w-full h-8" />;
}

export function AdminPage({ onNavigate }: AdminPageProps) {
  const { user } = useAuth();
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [formSettings, setFormSettings] = useState<GameSettings | null>(null);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingStage, setUploadingStage] = useState<AudioStage | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);

  // Live Score Editor state per user
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, string>>({});
  const [savingScoreId, setSavingScoreId] = useState<string | null>(null);

  // Special Events & AI Elimination Tournament state
  const [events, setEvents] = useState<SpecialEvent[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [eventRegs, setEventRegs] = useState<EventRegistration[]>([]);
  const [eventBrackets, setEventBrackets] = useState<EventBracketMatch[]>([]);

  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [evtTitle, setEvtTitle] = useState('');
  const [evtDesc, setEvtDesc] = useState('');
  const [evtBranch, setEvtBranch] = useState<LegalBranch>('Constitucional');
  const [evtComplexity, setEvtComplexity] = useState<SpecialEventComplexity>('SUPREMO');
  const [evtPrize, setEvtPrize] = useState('');
  const [evtActive, setEvtActive] = useState(true);
  const [evtRegenerateCase, setEvtRegenerateCase] = useState(true);
  const [savingEvent, setSavingEvent] = useState(false);

  const [grantUsername, setGrantUsername] = useState('');
  const [grantingAccess, setGrantingAccess] = useState(false);
  const [runningAiBracket, setRunningAiBracket] = useState(false);
  const [showEmergencyCancelPanel, setShowEmergencyCancelPanel] = useState(false);
  const [emergencyCancelReason, setEmergencyCancelReason] = useState('');
  const [cancellingEvent, setCancellingEvent] = useState(false);

  // Statistical Analytics + Auto Voice Narrator state
  const [analyticsInsight, setAnalyticsInsight] = useState<AdminAnalyticsInsight | null>(null);
  const [loadingInsight, setLoadingInsight] = useState(false);
  const [narratingInsight, setNarratingInsight] = useState(false);
  const [autoSpeechBlocked, setAutoSpeechBlocked] = useState(false);
  const hasAutoAnalyzedRef = useRef(false);

  // Complaints & Suggestions Inbox
  const [feedbackList, setFeedbackList] = useState<FeedbackItem[]>([]);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [deletingFeedbackId, setDeletingFeedbackId] = useState<string | null>(null);

  // Official Broadcast Announcements
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [sendingAnn, setSendingAnn] = useState(false);
  const [recentAnnouncements, setRecentAnnouncements] = useState<AdminAnnouncement[]>([]);

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetchAdminOverview();
      setData(res);
      setFormSettings(res.settings);
      setScoreDrafts((prev) => {
        const next: Record<string, string> = {};
        for (const u of res.users) {
          next[u.id] = prev[u.id] ?? String(u.points);
        }
        return next;
      });
      setError('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo cargar el panel administrativo.'
      );
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'ADMIN') {
      void loadOverview();
    }
  }, [loadOverview, user?.role]);

  useEffect(() => {
    if (user?.role !== 'ADMIN') return;
    const unsubEvents = subscribeSpecialEvents(true, (list) => {
      setEvents(list);
      setSelectedEventId((curr) =>
        curr && list.some((e) => e.id === curr) ? curr : list[0]?.id ?? ''
      );
    });
    const unsubFeedback = subscribeAllFeedback(setFeedbackList);
    const unsubAnn = subscribeRecentAnnouncements(setRecentAnnouncements);
    return () => {
      unsubEvents();
      unsubFeedback();
      unsubAnn();
    };
  }, [user?.role]);

  useEffect(() => {
    setEventRegs([]);
    setEventBrackets([]);
    setShowEmergencyCancelPanel(false);
    setEmergencyCancelReason('');
    if (!selectedEventId) return;
    const unsub = subscribeEventDetails(selectedEventId, ({ registrations, brackets }) => {
      setEventRegs(registrations);
      setEventBrackets(brackets);
    });
    return () => unsub();
  }, [selectedEventId]);

  useEffect(() => {
    return () => {
      stopCourtroomNarration();
    };
  }, []);

  const analytics = useMemo(
    () => buildAdminPlatformAnalytics(data?.users ?? [], data?.matches ?? [], events),
    [data?.matches, data?.users, events]
  );
  const analyticsRef = useRef(analytics);
  analyticsRef.current = analytics;

  const handleAnalyzeWithAi = useCallback(async (isAuto = false) => {
    setLoadingInsight(true);
    setAutoSpeechBlocked(false);
    if (!isAuto) setError('');
    try {
      const insight = await requestAdminAnalyticsInsight(analyticsRef.current);
      setAnalyticsInsight(insight);
      if (insight.guion_narrador) {
        stopCourtroomNarration();
        setNarratingInsight(true);
        const started = speakCourtroomNarration(
          insight.guion_narrador,
          () => {
            setNarratingInsight(false);
            setAutoSpeechBlocked(false);
          },
          () => {
            setNarratingInsight(false);
            if (isAuto) setAutoSpeechBlocked(true);
          }
        );
        if (!started) {
          setNarratingInsight(false);
          if (isAuto) setAutoSpeechBlocked(true);
        }
      }
    } catch (err) {
      if (!isAuto) {
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo generar el análisis estadístico con IA.'
        );
      }
    } finally {
      setLoadingInsight(false);
    }
  }, []);

  // Automatically analyze and speak statistical summary when Admin enters /admin
  useEffect(() => {
    if (user?.role !== 'ADMIN' || !data || hasAutoAnalyzedRef.current) return;
    hasAutoAnalyzedRef.current = true;
    void handleAnalyzeWithAi(true);
  }, [data, handleAnalyzeWithAi, user?.role]);

  if (!user || user.role !== 'ADMIN') {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 text-center space-y-4">
        <p className="text-sm text-red-300">Acceso restringido a cuentas de administración.</p>
        <button
          type="button"
          onClick={() => onNavigate('/dashboard')}
          className="rounded-lg bg-[#d4af37] px-5 py-2 text-xs font-bold text-[#090d16] cursor-pointer"
        >
          Volver al Lobby
        </button>
      </main>
    );
  }

  const selectedEvent = events.find((e) => e.id === selectedEventId) ?? null;

  const handleToggleAnalyticsNarration = () => {
    if (!analyticsInsight?.guion_narrador) return;
    setAutoSpeechBlocked(false);
    if (narratingInsight) {
      stopCourtroomNarration();
      setNarratingInsight(false);
      return;
    }
    setNarratingInsight(true);
    const started = speakCourtroomNarration(
      analyticsInsight.guion_narrador,
      () => setNarratingInsight(false),
      () => setNarratingInsight(false)
    );
    if (!started) setNarratingInsight(false);
  };

  const handleApplyEventIdea = (idea: AdminAnalyticsIdea) => {
    setEditingEventId(null);
    setEvtTitle(idea.titulo);
    const matchedBranch = LEGAL_BRANCHES.find((b) => b === idea.rama) ?? 'Constitucional';
    setEvtBranch(matchedBranch);
    setEvtComplexity(idea.complejidad);
    setEvtPrize(idea.premio_sugerido);
    setEvtDesc(idea.motivo);
    setEvtActive(true);
    setEvtRegenerateCase(true);
    setStatusMsg(
      `Propuesta "${idea.titulo}" cargada en el creador de Eventos Especiales.`
    );
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formSettings) return;
    const groupUrlCheck = validateWhatsAppGroupUrl(formSettings.whatsapp_group_url || '');
    if (!groupUrlCheck.valid) {
      setError(groupUrlCheck.error || 'Enlace de grupo de WhatsApp inválido.');
      return;
    }
    setSavingSettings(true);
    setStatusMsg('');
    setError('');
    try {
      const saved = await updateGlobalSettings({
        ...formSettings,
        whatsapp_group_url: groupUrlCheck.normalized,
      });
      setFormSettings(saved);
      setStatusMsg('Parámetros del Tribunal y Grupo de WhatsApp guardados permanentemente en la nube.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar configuración.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleToggleUserFlag = async (
    target: AdminUserRow,
    patch: { is_premium?: boolean; is_banned?: boolean }
  ) => {
    setError('');
    setStatusMsg('');
    try {
      await adminUpdateUserFlags(target.id, patch, target.username);
      await loadOverview();
      setStatusMsg(`Cuenta @${target.username} actualizada en la nube.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el usuario.');
    }
  };

  const handleSaveUserScore = async (target: AdminUserRow) => {
    const raw = scoreDrafts[target.id] ?? String(target.points);
    const parsed = Math.max(0, Math.min(1_000_000, Math.floor(Number(raw))));
    if (!Number.isFinite(parsed)) {
      setError('Ingresa un puntaje numérico válido.');
      return;
    }
    setSavingScoreId(target.id);
    setError('');
    setStatusMsg('');
    try {
      const res = await adminUpdateUserScore(target.id, parsed, target.username);
      setScoreDrafts((prev) => ({ ...prev, [target.id]: String(res.points) }));
      await loadOverview();
      setStatusMsg(
        `Puntaje de @${target.username} actualizado a ${res.points} pts (${res.rank_title}) en tiempo real.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo modificar el puntaje.');
    } finally {
      setSavingScoreId(null);
    }
  };

  const handleDeleteUser = async (target: AdminUserRow) => {
    setError('');
    setStatusMsg('');
    setDeletingUserId(target.id);
    try {
      await adminDeleteUserAccount(target.id, target.username);
      setConfirmDeleteUserId(null);
      await loadOverview();
      setStatusMsg(`Cuenta @${target.username} eliminada permanentemente.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la cuenta.');
    } finally {
      setDeletingUserId(null);
    }
  };

  const handleUploadStageMusic = async (stage: AudioStage, file: File | null) => {
    if (!file || !formSettings) return;
    setError('');
    setStatusMsg('');
    if (file.size > 14 * 1024 * 1024) {
      setError('El archivo de audio supera el máximo permitido de 14 MB.');
      return;
    }
    setUploadingStage(stage);
    try {
      const updated = await uploadStageAudioTrack(stage, file, user.id, formSettings);
      setFormSettings(updated);
      setStatusMsg(`Música guardada permanentemente: ${file.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al subir música.');
    } finally {
      setUploadingStage(null);
    }
  };

  const handleClearStageMusic = async (stage: AudioStage) => {
    if (!formSettings) return;
    setError('');
    setStatusMsg('');
    setUploadingStage(stage);
    try {
      const saved = await clearStageAudioTrack(stage, formSettings);
      setFormSettings(saved);
      setStatusMsg('Se restauró la música predeterminada para ese momento.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo restaurar la música.');
    } finally {
      setUploadingStage(null);
    }
  };

  const resetEventForm = () => {
    setEditingEventId(null);
    setEvtTitle('');
    setEvtDesc('');
    setEvtBranch('Constitucional');
    setEvtComplexity('SUPREMO');
    setEvtPrize('');
    setEvtActive(true);
    setEvtRegenerateCase(true);
  };

  const handleSaveSpecialEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setStatusMsg('');
    setSavingEvent(true);
    try {
      const editingEvt = editingEventId
        ? events.find((ev) => ev.id === editingEventId)
        : undefined;
      const saved = await adminCreateOrUpdateSpecialEvent(user, {
        eventId: editingEventId ?? undefined,
        title: evtTitle,
        description: evtDesc,
        legalBranch: evtBranch,
        complexity: evtComplexity,
        prizeDescription: evtPrize,
        isActive: evtActive,
        generateNewCase: !editingEvt || evtRegenerateCase,
        existingCaseData: editingEvt?.case_data,
      });
      setSelectedEventId(saved.id);
      resetEventForm();
      setStatusMsg(
        `Evento Especial "${saved.title}" guardado con caso fuerte IA (${saved.is_active ? 'Activo para usuarios' : 'Oculto'}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el evento especial.');
    } finally {
      setSavingEvent(false);
    }
  };

  const handleGrantByUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvent || !grantUsername.trim()) return;
    setGrantingAccess(true);
    setError('');
    setStatusMsg('');
    try {
      await adminGrantEventAccessByUsername(selectedEvent, grantUsername);
      setStatusMsg(`Acceso otorgado a @${grantUsername.replace(/^@+/, '')} y notificado.`);
      setGrantUsername('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo otorgar acceso.');
    } finally {
      setGrantingAccess(false);
    }
  };

  const handleGenerateFirstRound = async () => {
    if (!selectedEvent) return;
    const approved = eventRegs.filter((r) => r.status === 'APPROVED');
    if (approved.length < 2) {
      setError('Necesitas al menos 2 participantes aprobados para iniciar las llaves.');
      return;
    }
    setRunningAiBracket(true);
    setError('');
    setStatusMsg('');
    try {
      await adminGenerateAiStrategicRound(selectedEvent, 1, approved);
      setStatusMsg(
        `Ronda 1 generada estratégicamente por IA con ${approved.length} participantes y notificaciones enviadas.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar la ronda con IA.');
    } finally {
      setRunningAiBracket(false);
    }
  };

  const handleAdvanceOrCrown = async () => {
    if (!selectedEvent) return;
    setRunningAiBracket(true);
    setError('');
    setStatusMsg('');
    try {
      const res = await adminSyncAndAdvanceOrCrownEvent(
        selectedEvent,
        eventBrackets,
        eventRegs
      );
      setStatusMsg(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo sincronizar la ronda.');
    } finally {
      setRunningAiBracket(false);
    }
  };

  const handleEmergencyCancelEvent = async () => {
    if (!selectedEvent) return;
    setCancellingEvent(true);
    setError('');
    setStatusMsg('');
    try {
      const res = await adminCancelSpecialEvent(selectedEvent, emergencyCancelReason);
      setShowEmergencyCancelPanel(false);
      setEmergencyCancelReason('');
      setStatusMsg(
        `Evento "${selectedEvent.title}" cancelado por emergencia. Salas cerradas: ${res.cancelledMatches} · Notificaciones enviadas: ${res.notifiedUsers}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cancelar el evento.');
    } finally {
      setCancellingEvent(false);
    }
  };

  const handleSendAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingAnn(true);
    setError('');
    setStatusMsg('');
    try {
      const res = await adminSendBroadcastAnnouncement(user, {
        title: annTitle,
        body: annBody,
      });
      setAnnTitle('');
      setAnnBody('');
      setStatusMsg(
        `Comunicado oficial enviado a ${res.recipientCount} litigante(s) mediante notificación inmediata.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el comunicado.');
    } finally {
      setSendingAnn(false);
    }
  };

  const handleReviewFeedback = async (item: FeedbackItem) => {
    setReviewingId(item.id);
    setError('');
    setStatusMsg('');
    try {
      await adminReviewFeedback(item, reviewNotes[item.id] ?? '');
      setStatusMsg(`Respuesta enviada a @${item.username} y marcada como revisada.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el buzón.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleDeleteFeedback = async (feedbackId: string) => {
    setDeletingFeedbackId(feedbackId);
    setError('');
    try {
      await adminDeleteFeedback(feedbackId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el registro.');
    } finally {
      setDeletingFeedbackId(null);
    }
  };

  const approvedCount = eventRegs.filter((r) => r.status === 'APPROVED').length;
  const pendingFeedbackCount = feedbackList.filter((f) => f.status === 'PENDING').length;

  return (
    <main className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#d4af37]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>Consola del Consejo Administrativo</span>
          </div>
          <h1 className="font-judicial text-3xl font-bold text-white mt-1">
            Administración de IUS DEBATE PERÚ
          </h1>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/50 bg-red-950/50 px-4 py-3 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* STATISTICAL DASHBOARD + AI INTERPRETER & DAILY RECOMMENDATIONS */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-5 sm:p-6 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold text-[#d4af37]">
              <BarChart3 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>OBSERVATORIO ESTADÍSTICO Y NARRADOR IA</span>
            </div>
            <h2 className="font-judicial text-2xl font-bold text-white mt-1">
              Progreso de Litigantes, Audiencias y Recomendaciones Diarias
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Analiza el rendimiento real de los jugadores y escucha la interpretación estadística del narrador IA con ideas para tus eventos especiales.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
            {analyticsInsight?.guion_narrador && (
              <button
                type="button"
                onClick={handleToggleAnalyticsNarration}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-slate-700 bg-[#090d16] px-4 py-2 text-xs font-semibold text-white hover:border-[#d4af37] cursor-pointer"
              >
                {narratingInsight ? (
                  <>
                    <VolumeX className="h-4 w-4 text-red-400 shrink-0" aria-hidden="true" />
                    <span>Detener Voz</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-4 w-4 text-[#d4af37] shrink-0" aria-hidden="true" />
                    <span>Escuchar Narrador IA</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              disabled={loadingInsight || !data}
              onClick={() => void handleAnalyzeWithAi(false)}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-[#d4af37] px-4 py-2 text-center text-xs font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-60 cursor-pointer"
            >
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {loadingInsight
                  ? 'Analizando métricas con IA...'
                  : 'Analizar Estadísticas y Narrar con IA'}
              </span>
            </button>
          </div>
        </div>

        {autoSpeechBlocked && analyticsInsight?.guion_narrador && !narratingInsight && (
          <div className="rounded-lg border border-[#d4af37]/40 bg-[#141a29] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
            <span>
              El navegador pausó el audio automático inicial. Pulsa para escuchar la explicación por voz ahora.
            </span>
            <button
              type="button"
              onClick={handleToggleAnalyticsNarration}
              className="inline-flex items-center gap-1.5 rounded bg-[#d4af37] px-3 py-1 text-[11px] font-bold text-[#090d16] hover:bg-[#e5c453] cursor-pointer"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Escuchar Narrador IA</span>
            </button>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="min-w-0 rounded-xl border border-slate-800 bg-[#090d16] p-3.5 sm:p-4 space-y-1">
            <div className="flex items-center justify-between gap-1 text-xs text-slate-400">
              <span className="truncate">Total Litigantes</span>
              <Users className="h-4 w-4 text-[#d4af37] shrink-0" aria-hidden="true" />
            </div>
            <p className="font-mono text-xl sm:text-2xl font-bold text-white tabular-nums">
              {analytics.totalUsers}
            </p>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {analytics.activeOnlineUsers} en línea · {analytics.premiumUsers} Premium
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-slate-800 bg-[#090d16] p-3.5 sm:p-4 space-y-1">
            <div className="flex items-center justify-between gap-1 text-xs text-slate-400">
              <span className="truncate">Promedio Puntaje</span>
              <TrendingUp className="h-4 w-4 text-[#d4af37] shrink-0" aria-hidden="true" />
            </div>
            <p className="font-mono text-xl sm:text-2xl font-bold text-[#d4af37] tabular-nums">
              {analytics.avgPoints} pts
            </p>
            <p className="text-[11px] text-slate-400 tabular-nums">
              Acumulado global: {analytics.totalPoints} pts
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#090d16] p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Audiencias Totales</span>
              <BarChart3 className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
            </div>
            <p className="font-mono text-2xl font-bold text-white tabular-nums">
              {analytics.totalMatches}
            </p>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {analytics.finishedMatches} finalizadas · {analytics.activeMatches} activas
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#090d16] p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Eventos Especiales</span>
              <Trophy className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
            </div>
            <p className="font-mono text-2xl font-bold text-white tabular-nums">
              {analytics.activeEvents}
            </p>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {analytics.totalEvents} torneos configurados
            </p>
          </div>
        </div>

        {/* Visual Charts Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Chart 1: Rank Progress Distribution */}
          <div className="rounded-xl border border-slate-800 bg-[#090d16] p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Progreso por Rango Jurídico
            </h3>
            <div className="space-y-2.5">
              {analytics.rankDistribution.map((item) => (
                <div key={item.title} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-200 truncate pr-2">{item.title}</span>
                    <span className="font-mono text-[#d4af37] tabular-nums shrink-0">
                      {item.count} ({item.percent}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-[#d4af37] transition-all"
                      style={{ width: `${item.percent}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Chart 2: Branches & Modes SVG/Bar Breakdown */}
          <div className="rounded-xl border border-slate-800 bg-[#090d16] p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Debates por Rama del Derecho
            </h3>
            <div className="space-y-2.5">
              {analytics.branchDistribution.map((item) => (
                <div key={item.branch} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-200 truncate pr-2">{item.branch}</span>
                    <span className="font-mono text-emerald-400 tabular-nums shrink-0">
                      {item.count} ({item.percent}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-emerald-500 transition-all"
                      style={{ width: `${item.percent}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-800 pt-3 grid grid-cols-2 gap-2 text-[11px]">
              {analytics.modeDistribution.map((m) => (
                <div
                  key={m.label}
                  className="rounded-lg border border-slate-800 bg-[#0e1525] px-2.5 py-1.5 flex items-center justify-between"
                >
                  <span className="text-slate-300 truncate pr-1">{m.label}</span>
                  <span className="font-mono font-bold text-white tabular-nums">{m.count}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Chart 3: Top Litigants Progress Comparison */}
          <div className="rounded-xl border border-slate-800 bg-[#090d16] p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Líderes del Escalafón
            </h3>
            {analytics.topLitigants.length === 0 ? (
              <p className="text-xs text-slate-500">Sin litigantes registrados aún.</p>
            ) : (
              <div className="space-y-2.5">
                {analytics.topLitigants.map((lit, idx) => {
                  const maxPts = Math.max(200, analytics.topLitigants[0]?.points || 200);
                  const barPct = Math.max(4, Math.round((lit.points / maxPts) * 100));
                  return (
                    <div key={lit.username} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-white font-semibold truncate pr-2">
                          {idx + 1}. @{lit.username}
                        </span>
                        <span className="font-mono text-[#d4af37] tabular-nums shrink-0">
                          {lit.points} pts
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full bg-sky-400 transition-all"
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* AI Interpretation, Voice Narrator Script & Daily Recommendations */}
        {analyticsInsight && (
          <div className="rounded-xl border border-[#d4af37]/50 bg-[#090d16] p-5 space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-6 space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-[#d4af37]">
                  Interpretación Estadística del Tribunal IA
                </p>
                <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-line">
                  {analyticsInsight.interpretacion_estadistica}
                </p>
                <div className="rounded-lg border border-slate-800 bg-[#0e1525] p-3 mt-2">
                  <p className="text-[11px] font-semibold text-slate-400 mb-1">
                    Síntesis del Narrador (Voz):
                  </p>
                  <p className="text-xs text-slate-200 italic leading-relaxed">
                    "{analyticsInsight.guion_narrador}"
                  </p>
                </div>
              </div>

              <div className="lg:col-span-6 space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Recomendaciones Diarias para Dinamizar el Juego
                </p>
                <ul className="space-y-2 text-xs text-slate-200">
                  {analyticsInsight.recomendaciones_diarias.map((rec, idx) => (
                    <li
                      key={idx}
                      className="rounded-lg border border-slate-800 bg-[#0e1525] px-3 py-2 flex items-start gap-2.5"
                    >
                      <span className="font-mono font-bold text-[#d4af37] tabular-nums">
                        0{idx + 1}
                      </span>
                      <span className="leading-relaxed">{rec}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {analyticsInsight.ideas_eventos_especiales.length > 0 && (
              <div className="border-t border-slate-800 pt-4 space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-[#d4af37]">
                  Sugerencias de Eventos Especiales para Configurar Hoy
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {analyticsInsight.ideas_eventos_especiales.map((idea, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-800 bg-[#0e1525] p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="font-bold text-[#d4af37]">{idea.rama}</span>
                          <span className="text-slate-600">·</span>
                          <span className="text-emerald-400 font-semibold">{idea.complejidad}</span>
                        </div>
                        <h4 className="text-sm font-bold text-white">{idea.titulo}</h4>
                        <p className="text-xs text-slate-300 leading-relaxed">{idea.motivo}</p>
                        <p className="text-[11px] text-slate-400">
                          Premio sugerido: <strong className="text-white">{idea.premio_sugerido}</strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleApplyEventIdea(idea)}
                        className="self-start rounded-lg border border-[#d4af37]/60 bg-[#090d16] px-3.5 py-1.5 text-xs font-bold text-[#d4af37] hover:bg-[#d4af37] hover:text-[#090d16] cursor-pointer"
                      >
                        Usar en Evento Especial
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* OFFICIAL BROADCAST ANNOUNCEMENTS + COMPLAINTS & SUGGESTIONS INBOX */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Official Broadcast Announcements */}
        <section className="lg:col-span-6 min-w-0 rounded-xl border border-[#d4af37]/40 bg-[#0e1525] p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold text-[#d4af37]">
                <Megaphone className="h-4 w-4" aria-hidden="true" />
                <span>COMUNICADOS OFICIALES DEL TRIBUNAL</span>
              </div>
              <h2 className="font-judicial text-2xl font-bold text-white mt-1">
                Enviar Notificación a Todos los Usuarios
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Publica avisos importantes, fechas de torneos o cambios de reglas. Todos los litigantes los recibirán al instante en su campana de notificaciones.
              </p>
            </div>
          </div>

          <form onSubmit={handleSendAnnouncement} className="space-y-3.5">
            <div>
              <label htmlFor="ann-title" className="block text-xs font-semibold text-slate-300 mb-1">
                Título del Comunicado
              </label>
              <input
                id="ann-title"
                type="text"
                required
                minLength={3}
                maxLength={140}
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="ej. Apertura de inscripciones Copa Suprema este viernes"
                className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="ann-body" className="block text-xs font-semibold text-slate-300 mb-1">
                Mensaje para los Litigantes
              </label>
              <textarea
                id="ann-body"
                rows={3}
                required
                minLength={6}
                maxLength={580}
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="Redacta el comunicado completo con claridad..."
                className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={sendingAnn}
              className="inline-flex items-center gap-2 rounded-lg bg-[#d4af37] px-5 py-2.5 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-60 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{sendingAnn ? 'Enviando comunicado...' : 'Enviar a Todos los Litigantes'}</span>
            </button>
          </form>

          {recentAnnouncements.length > 0 && (
            <div className="border-t border-slate-800 pt-4 space-y-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Comunicados Emitidos ({recentAnnouncements.length})
              </p>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {recentAnnouncements.slice(0, 8).map((ann) => (
                  <div
                    key={ann.id}
                    className="rounded-lg border border-slate-800 bg-[#090d16] p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white">{ann.title}</span>
                      <span className="font-mono text-[10px] text-[#d4af37] shrink-0">
                        {ann.recipient_count} usuarios
                      </span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">{ann.body}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Complaints & Suggestions Admin Inbox */}
        <section className="lg:col-span-6 min-w-0 rounded-xl border border-slate-800 bg-[#0e1525] p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                <MessageSquareWarning className="h-4 w-4" aria-hidden="true" />
                <span>BUZÓN DE QUEJAS Y SUGERENCIAS</span>
              </div>
              <h2 className="font-judicial text-2xl font-bold text-white mt-1">
                Mensajes de los Usuarios ({feedbackList.length})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {pendingFeedbackCount > 0
                  ? `Tienes ${pendingFeedbackCount} mensaje(s) pendiente(s) por revisar y responder.`
                  : 'Todos los comentarios recibidos han sido revisados.'}
              </p>
            </div>
          </div>

          {feedbackList.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">
              Aún no hay quejas ni sugerencias enviadas por los litigantes.
            </div>
          ) : (
            <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
              {feedbackList.map((fb) => (
                <div
                  key={fb.id}
                  className={`rounded-xl border p-4 text-xs space-y-2.5 ${
                    fb.status === 'PENDING'
                      ? 'border-amber-500/40 bg-[#12192a]'
                      : 'border-slate-800 bg-[#090d16]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-bold text-[10px] uppercase tracking-wider ${
                          fb.category === 'QUEJA' ? 'text-amber-300' : 'text-[#d4af37]'
                        }`}
                      >
                        {fb.category}
                      </span>
                      <span className="text-white font-semibold">@{fb.username}</span>
                      {fb.full_name && (
                        <span className="text-slate-400">({fb.full_name})</span>
                      )}
                    </div>
                    <span
                      className={`font-semibold text-[11px] ${
                        fb.status === 'REVIEWED' ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {fb.status === 'REVIEWED' ? 'Revisado' : 'Pendiente'}
                    </span>
                  </div>

                  <div>
                    <p className="font-bold text-white text-sm">{fb.subject}</p>
                    <p className="text-slate-300 leading-relaxed mt-1">{fb.message}</p>
                  </div>

                  {fb.status === 'PENDING' ? (
                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <input
                        type="text"
                        maxLength={400}
                        value={reviewNotes[fb.id] ?? ''}
                        onChange={(e) =>
                          setReviewNotes((prev) => ({ ...prev, [fb.id]: e.target.value }))
                        }
                        placeholder="Respuesta opcional para el usuario..."
                        className="flex-1 rounded-lg border border-slate-700 bg-[#090d16] px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={reviewingId === fb.id}
                          onClick={() => void handleReviewFeedback(fb)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-[#090d16] hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{reviewingId === fb.id ? 'Guardando...' : 'Marcar Revisado'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={deletingFeedbackId === fb.id}
                          onClick={() => void handleDeleteFeedback(fb.id)}
                          aria-label="Eliminar registro"
                          className="rounded-lg border border-red-500/40 px-2.5 py-1.5 text-[11px] text-red-300 hover:bg-red-950/40 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2">
                      <p className="text-[11px] text-emerald-300">
                        {fb.admin_note ? `Respuesta: ${fb.admin_note}` : 'Marcado como revisado.'}
                      </p>
                      <button
                        type="button"
                        disabled={deletingFeedbackId === fb.id}
                        onClick={() => void handleDeleteFeedback(fb.id)}
                        className="rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300 hover:bg-red-950/40 cursor-pointer shrink-0"
                      >
                        Eliminar
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Game Settings Form */}
      {formSettings && (
        <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-5">
          <div>
            <h2 className="font-judicial text-2xl font-bold text-white">
              Reglas de Tiempo, Puntuación y Juez IA
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Los cambios se almacenan permanentemente en la nube y aplican de inmediato a las nuevas audiencias.
            </p>
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-6">
            <div className="rounded-lg border border-slate-800 bg-[#090d16] px-4 py-3 text-xs text-slate-300">
              <span className="font-semibold text-[#d4af37]">Fase 1 (Narrador en sala):</span>{' '}
              Sin límite de reloj; el tiempo de <strong className="text-white">Alegato Apertura</strong> comienza automáticamente cuando el narrador termina de explicar las reglas y el caso. En los turnos de debate, primero se narra lo que argumentó el rival y luego se activa el reloj.
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label htmlFor="set-opening" className="block text-xs font-semibold text-slate-300 mb-1">
                  Alegato Apertura (s)
                </label>
                <input
                  id="set-opening"
                  type="number"
                  min={20}
                  max={300}
                  value={formSettings.opening_sec}
                  onChange={(e) =>
                    setFormSettings({ ...formSettings, opening_sec: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-[#d4af37] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="set-debate" className="block text-xs font-semibold text-slate-300 mb-1">
                  Choque Argumentos (s)
                </label>
                <input
                  id="set-debate"
                  type="number"
                  min={20}
                  max={300}
                  value={formSettings.debate_sec}
                  onChange={(e) =>
                    setFormSettings({ ...formSettings, debate_sec: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-[#d4af37] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="set-judgeq" className="block text-xs font-semibold text-slate-300 mb-1">
                  Pregunta Juez IA (s)
                </label>
                <input
                  id="set-judgeq"
                  type="number"
                  min={15}
                  max={180}
                  value={formSettings.judge_q_sec}
                  onChange={(e) =>
                    setFormSettings({ ...formSettings, judge_q_sec: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-[#d4af37] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="set-closing" className="block text-xs font-semibold text-slate-300 mb-1">
                  Alegato Clausura (s)
                </label>
                <input
                  id="set-closing"
                  type="number"
                  min={20}
                  max={300}
                  value={formSettings.closing_sec}
                  onChange={(e) =>
                    setFormSettings({ ...formSettings, closing_sec: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-[#d4af37] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label htmlFor="set-win" className="block text-xs font-semibold text-slate-300 mb-1">
                  Puntos por Victoria
                </label>
                <input
                  id="set-win"
                  type="number"
                  min={5}
                  max={100}
                  value={formSettings.points_win}
                  onChange={(e) =>
                    setFormSettings({ ...formSettings, points_win: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-[#d4af37] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="set-loss" className="block text-xs font-semibold text-slate-300 mb-1">
                  Puntos por Derrota
                </label>
                <input
                  id="set-loss"
                  type="number"
                  min={-100}
                  max={0}
                  value={formSettings.points_loss}
                  onChange={(e) =>
                    setFormSettings({ ...formSettings, points_loss: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-[#d4af37] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="set-wa" className="block text-xs font-semibold text-slate-300 mb-1">
                  WhatsApp Oficial Premium y Eventos
                </label>
                <input
                  id="set-wa"
                  type="text"
                  value={formSettings.whatsapp_phone}
                  onChange={(e) =>
                    setFormSettings({ ...formSettings, whatsapp_phone: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-sm text-white focus:border-[#d4af37] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="set-strict"
                  className="block text-xs font-semibold text-slate-300 mb-1"
                >
                  Rigor del Juez IA
                </label>
                <select
                  id="set-strict"
                  value={formSettings.judge_strictness}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      judge_strictness: e.target.value as GameSettings['judge_strictness'],
                    })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                >
                  <option value="MODERADO">MODERADO</option>
                  <option value="ALTO">ALTO</option>
                  <option value="IMPLACABLE">IMPLACABLE</option>
                </select>
              </div>
            </div>

            <div className="rounded-xl border border-emerald-500/30 bg-[#090d16] p-4 space-y-2">
              <label
                htmlFor="set-wa-group"
                className="flex items-center gap-2 text-xs font-semibold text-emerald-300"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                <span>Enlace de Invitación al Grupo de WhatsApp (Botón del Lobby)</span>
              </label>
              <input
                id="set-wa-group"
                type="url"
                value={formSettings.whatsapp_group_url}
                onChange={(e) =>
                  setFormSettings({ ...formSettings, whatsapp_group_url: e.target.value })
                }
                placeholder="https://chat.whatsapp.com/TuCodigoDeGrupo"
                className="w-full rounded-lg border border-slate-700 bg-[#0e1525] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
              />
              <p className="text-[11px] text-slate-400">
                Si dejas este campo vacío y guardas, el botón del lobby mostrará una ventana informando que por el momento no cuentan con grupo de WhatsApp.
              </p>
            </div>

            {/* Music & Per-Stage Volume Controls */}
            <div className="border-t border-slate-800 pt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-2 font-judicial text-xl font-bold text-white">
                    <Music className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
                    <span>Música de Fondo y Volúmenes por Momento</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Sube archivos MP3, WAV, OGG, M4A o WEBM (máx. 14 MB) distintos para cada momento. Permanecen guardados en la nube incluso tras cerrar sesión.
                  </p>
                </div>

                <label className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#090d16] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formSettings.music_enabled === 1}
                    onChange={(e) =>
                      setFormSettings({
                        ...formSettings,
                        music_enabled: e.target.checked ? 1 : 0,
                      })
                    }
                    className="accent-[#d4af37]"
                  />
                  <span>Música de sala activa</span>
                </label>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {(
                  [
                    {
                      stage: 'narration' as const,
                      title: '1. Explicación del Narrador',
                      desc: 'Suena mientras el narrador explica las reglas, el caso y las posturas.',
                      trackId: formSettings.music_narration_id,
                      mime: formSettings.music_narration_mime,
                      name: formSettings.music_narration_name,
                      volKey: 'music_vol_narration' as const,
                      volValue: formSettings.music_vol_narration,
                    },
                    {
                      stage: 'debate' as const,
                      title: '2. Durante el Debate',
                      desc: 'Se reduce al volumen indicado mientras los equipos exponen y refutan (si no subes otra pista, continúa la pista inicial a menor volumen).',
                      trackId: formSettings.music_debate_id,
                      mime: formSettings.music_debate_mime,
                      name: formSettings.music_debate_name,
                      volKey: 'music_vol_debate' as const,
                      volValue: formSettings.music_vol_debate,
                    },
                    {
                      stage: 'verdict' as const,
                      title: '3. Veredicto y Resultados',
                      desc: 'Vuelve a su volumen normal o cambia a una pista de fallo final al anunciar resultados.',
                      trackId: formSettings.music_verdict_id,
                      mime: formSettings.music_verdict_mime,
                      name: formSettings.music_verdict_name,
                      volKey: 'music_vol_verdict' as const,
                      volValue: formSettings.music_vol_verdict,
                    },
                  ] as const
                ).map((item) => (
                  <div
                    key={item.stage}
                    className="rounded-xl border border-slate-800 bg-[#090d16] p-4 space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-1.5">
                      <p className="text-xs font-bold text-[#d4af37]">{item.title}</p>
                      <p className="text-[11px] text-slate-400 leading-relaxed">{item.desc}</p>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <label htmlFor={`vol-${item.stage}`} className="font-semibold text-slate-300">
                          Volumen
                        </label>
                        <span className="font-mono font-bold text-[#d4af37] tabular-nums">
                          {item.volValue}%
                        </span>
                      </div>
                      <input
                        id={`vol-${item.stage}`}
                        type="range"
                        min={0}
                        max={100}
                        value={item.volValue}
                        onChange={(e) =>
                          setFormSettings({
                            ...formSettings,
                            [item.volKey]: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[#d4af37] cursor-pointer"
                      />
                    </div>

                    <div className="space-y-2 border-t border-slate-800 pt-3">
                      <p className="text-[11px] text-slate-300 truncate">
                        Archivo actual:{' '}
                        <span className="font-semibold text-white">
                          {item.name || 'Instrumental predeterminada'}
                        </span>
                      </p>

                      {item.trackId && (
                        <StageAudioPreview trackId={item.trackId} mime={item.mime} />
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-[#d4af37] cursor-pointer">
                          <Upload className="h-3.5 w-3.5 text-[#d4af37]" aria-hidden="true" />
                          <span>
                            {uploadingStage === item.stage ? 'Subiendo...' : 'Subir audio'}
                          </span>
                          <input
                            type="file"
                            accept=".mp3,.wav,.ogg,.m4a,.webm,audio/*"
                            disabled={uploadingStage !== null}
                            onChange={(e) => {
                              const file = e.target.files?.[0] ?? null;
                              void handleUploadStageMusic(item.stage, file);
                              e.target.value = '';
                            }}
                            className="sr-only"
                          />
                        </label>

                        {item.trackId && (
                          <button
                            type="button"
                            disabled={uploadingStage !== null}
                            onClick={() => handleClearStageMusic(item.stage)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            <span>Restaurar</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-2 rounded-lg bg-[#d4af37] px-5 py-2.5 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-60 cursor-pointer"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{savingSettings ? 'Guardando...' : 'Guardar Configuración'}</span>
            </button>
          </form>
        </section>
      )}

      {/* SPECIAL EVENTS & AI STRATEGIC ELIMINATION TOURNAMENTS */}
      <section className="rounded-xl border border-[#d4af37]/40 bg-[#0e1525] p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-[#d4af37]">
              <Trophy className="h-4 w-4" aria-hidden="true" />
              <span>GESTIÓN DE EVENTOS ESPECIALES · ELIMINACIÓN CON IA</span>
            </div>
            <h2 className="font-judicial text-2xl font-bold text-white mt-1">
              Torneos de Casos Fuertes y Llaves Estratégicas
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Crea el evento con caso de alto rigor generado por IA, define el premio del campeón, aprueba inscritos por WhatsApp y genera cada ronda eliminatoria.
            </p>
          </div>
          {editingEventId && (
            <button
              type="button"
              onClick={resetEventForm}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              Crear Nuevo Evento
            </button>
          )}
        </div>

        <form onSubmit={handleSaveSpecialEvent} className="rounded-xl border border-slate-800 bg-[#090d16] p-5 space-y-4">
          <h3 className="text-sm font-bold text-white">
            {editingEventId ? 'Editar Evento Especial Seleccionado' : 'Crear Nuevo Evento Especial'}
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="evt-title" className="block text-xs font-semibold text-slate-300 mb-1">
                Título del Torneo
              </label>
              <input
                id="evt-title"
                type="text"
                required
                value={evtTitle}
                onChange={(e) => setEvtTitle(e.target.value)}
                placeholder="ej. Copa Suprema de Derecho Constitucional 2026"
                className="w-full rounded-lg border border-slate-700 bg-[#0e1525] px-3 py-2 text-sm text-white focus:border-[#d4af37] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="evt-branch" className="block text-xs font-semibold text-slate-300 mb-1">
                Rama del Derecho
              </label>
              <select
                id="evt-branch"
                value={evtBranch}
                onChange={(e) => setEvtBranch(e.target.value as LegalBranch)}
                className="w-full rounded-lg border border-slate-700 bg-[#0e1525] px-3 py-2 text-sm text-white focus:border-[#d4af37] focus:outline-none"
              >
                {LEGAL_BRANCHES.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="evt-complexity" className="block text-xs font-semibold text-slate-300 mb-1">
                Intensidad del Caso IA
              </label>
              <select
                id="evt-complexity"
                value={evtComplexity}
                onChange={(e) => setEvtComplexity(e.target.value as SpecialEventComplexity)}
                className="w-full rounded-lg border border-slate-700 bg-[#0e1525] px-3 py-2 text-sm text-white focus:border-[#d4af37] focus:outline-none"
              >
                <option value="ALTO IMPACTO">ALTO IMPACTO</option>
                <option value="CRISIS CONSTITUCIONAL">CRISIS CONSTITUCIONAL</option>
                <option value="SUPREMO">SUPREMO</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="evt-prize" className="block text-xs font-semibold text-slate-300 mb-1">
                Premio del Gran Ganador
              </label>
              <input
                id="evt-prize"
                type="text"
                required
                value={evtPrize}
                onChange={(e) => setEvtPrize(e.target.value)}
                placeholder="ej. +500 Puntos de Escalafón + Membresía Premium + Título Supremo"
                className="w-full rounded-lg border border-slate-700 bg-[#0e1525] px-3 py-2 text-sm text-white focus:border-[#d4af37] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="evt-desc" className="block text-xs font-semibold text-slate-300 mb-1">
              Descripción y Reglas del Evento
            </label>
            <textarea
              id="evt-desc"
              rows={2}
              value={evtDesc}
              onChange={(e) => setEvtDesc(e.target.value)}
              placeholder="Explica la dinámica eliminatoria y requisitos de participación..."
              className="w-full rounded-lg border border-slate-700 bg-[#0e1525] px-3 py-2 text-sm text-white focus:border-[#d4af37] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={evtActive}
                  onChange={(e) => setEvtActive(e.target.checked)}
                  className="accent-[#d4af37]"
                />
                <span>Visible y activo para todos los usuarios</span>
              </label>

              {editingEventId && (
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={evtRegenerateCase}
                    onChange={(e) => setEvtRegenerateCase(e.target.checked)}
                    className="accent-[#d4af37]"
                  />
                  <span>Generar un nuevo caso fuerte IA al guardar</span>
                </label>
              )}
            </div>

            <button
              type="submit"
              disabled={savingEvent}
              className="inline-flex items-center gap-2 rounded-lg bg-[#d4af37] px-5 py-2.5 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-60 cursor-pointer"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>
                {savingEvent
                  ? 'Generando caso fuerte con IA...'
                  : editingEventId
                  ? 'Guardar Cambios del Evento'
                  : 'Crear Evento y Generar Caso IA'}
              </span>
            </button>
          </div>
        </form>

        {/* Events List & Live Tournament Operations */}
        {events.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 min-w-0 space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Eventos Creados ({events.length})
              </p>
              {events.map((ev) => (
                <div
                  key={ev.id}
                  onClick={() => setSelectedEventId(ev.id)}
                  className={`rounded-xl border p-3.5 cursor-pointer space-y-2 transition-colors ${
                    ev.id === selectedEventId
                      ? 'border-[#d4af37] bg-[#141c31]'
                      : 'border-slate-800 bg-[#090d16] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-[#d4af37]">{ev.legal_branch}</span>
                    <span
                      className={
                        ev.status === 'CANCELLED'
                          ? 'text-red-400 font-semibold'
                          : ev.is_active
                          ? 'text-emerald-400'
                          : 'text-slate-500'
                      }
                    >
                      {ev.status === 'CANCELLED'
                        ? 'Cancelado'
                        : ev.is_active
                        ? 'Visible'
                        : 'Oculto'}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-white leading-snug break-words">{ev.title}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() =>
                        void adminToggleSpecialEventActive(ev.id, !ev.is_active).catch((err: Error) =>
                          setError(err.message)
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:border-[#d4af37] cursor-pointer"
                    >
                      {ev.is_active ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                      <span>{ev.is_active ? 'Ocultar' : 'Activar'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingEventId(ev.id);
                        setEvtTitle(ev.title);
                        setEvtDesc(ev.description);
                        setEvtBranch(ev.legal_branch as LegalBranch);
                        setEvtComplexity(ev.complexity);
                        setEvtPrize(ev.prize_description);
                        setEvtActive(ev.is_active);
                        setEvtRegenerateCase(false);
                      }}
                      className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:border-[#d4af37] cursor-pointer"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void adminDeleteSpecialEvent(ev.id).catch((err: Error) =>
                          setError(err.message)
                        )
                      }
                      className="rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300 hover:bg-red-950/40 cursor-pointer"
                    >
                      Eliminar
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {selectedEvent && (
              <div className="lg:col-span-8 min-w-0 rounded-xl border border-slate-800 bg-[#090d16] p-4 sm:p-5 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
                  <div className="min-w-0">
                    <h3 className="font-judicial text-xl font-bold text-white break-words">
                      {selectedEvent.title}
                    </h3>
                    <p className="text-xs text-[#d4af37] mt-0.5 break-words">
                      Premio: {selectedEvent.prize_description}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5 break-words">
                      Caso IA: <strong className="text-slate-200">{selectedEvent.case_data.titulo}</strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {selectedEvent.status === 'REGISTRATION' && (
                      <button
                        type="button"
                        disabled={runningAiBracket || approvedCount < 2}
                        onClick={() => void handleGenerateFirstRound()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#d4af37] px-4 py-2 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-50 cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {runningAiBracket
                            ? 'Sorteando con IA...'
                            : `Generar Ronda 1 IA (${approvedCount} aprobados)`}
                        </span>
                      </button>
                    )}

                    {selectedEvent.status === 'IN_PROGRESS' && (
                      <button
                        type="button"
                        disabled={runningAiBracket}
                        onClick={() => void handleAdvanceOrCrown()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-[#090d16] hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                      >
                        <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {runningAiBracket
                            ? 'Procesando ronda...'
                            : 'Sincronizar / Avanzar Ronda o Coronar'}
                        </span>
                      </button>
                    )}

                    {(selectedEvent.status === 'REGISTRATION' ||
                      selectedEvent.status === 'IN_PROGRESS') && (
                      <button
                        type="button"
                        onClick={() => setShowEmergencyCancelPanel((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/50 bg-red-950/35 px-3.5 py-2 text-xs font-semibold text-red-300 hover:bg-red-950/60 cursor-pointer"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Cancelar Evento (Emergencia)</span>
                      </button>
                    )}

                    {selectedEvent.status === 'CANCELLED' && (
                      <span className="rounded-lg border border-red-500/50 bg-red-950/40 px-3 py-1.5 text-xs font-bold text-red-300">
                        Cancelado por Emergencia
                      </span>
                    )}

                    {selectedEvent.status === 'FINISHED' && selectedEvent.champion_username && (
                      <span className="rounded-lg border border-[#d4af37] bg-[#d4af37]/15 px-3 py-1.5 text-xs font-bold text-[#d4af37]">
                        Campeón: @{selectedEvent.champion_username}
                      </span>
                    )}
                  </div>
                </div>

                {selectedEvent.status === 'CANCELLED' && (
                  <div className="rounded-lg border border-red-500/40 bg-red-950/30 p-3.5 text-xs text-red-200 space-y-1">
                    <p className="font-bold text-red-300">Este torneo fue cancelado por emergencia</p>
                    <p>
                      Motivo: {selectedEvent.cancel_reason || 'Cancelado por emergencia administrativa.'}
                    </p>
                  </div>
                )}

                {showEmergencyCancelPanel &&
                  (selectedEvent.status === 'REGISTRATION' ||
                    selectedEvent.status === 'IN_PROGRESS') && (
                    <div className="rounded-xl border border-red-500/50 bg-red-950/25 p-4 space-y-3">
                      <div className="flex items-start gap-2 text-xs text-red-200">
                        <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                        <p>
                          Esta acción suspenderá el evento, cerrará las salas abiertas del torneo y notificará automáticamente a todos los inscritos.
                        </p>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          maxLength={300}
                          value={emergencyCancelReason}
                          onChange={(e) => setEmergencyCancelReason(e.target.value)}
                          placeholder="Motivo de emergencia (ej. Reprogramación por fuerza mayor)..."
                          className="flex-1 rounded-lg border border-red-500/40 bg-[#090d16] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-red-400 focus:outline-none"
                        />
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={cancellingEvent}
                            onClick={() => void handleEmergencyCancelEvent()}
                            className="rounded-lg bg-red-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50 cursor-pointer"
                          >
                            {cancellingEvent ? 'Cancelando...' : 'Confirmar Cancelación'}
                          </button>
                          <button
                            type="button"
                            disabled={cancellingEvent}
                            onClick={() => setShowEmergencyCancelPanel(false)}
                            className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:text-white cursor-pointer"
                          >
                            Volver
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                {/* Direct Access Grant by @username */}
                {selectedEvent.status !== 'CANCELLED' && (
                  <form onSubmit={handleGrantByUsername} className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2">
                    <label htmlFor="grant-event-user" className="sr-only">
                      Dar acceso por @usuario
                    </label>
                    <input
                      id="grant-event-user"
                      type="text"
                      value={grantUsername}
                      onChange={(e) => setGrantUsername(e.target.value)}
                      placeholder="Habilitar acceso directo por @usuario..."
                      className="w-full sm:flex-1 sm:min-w-[200px] rounded-lg border border-slate-700 bg-[#0e1525] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={grantingAccess || !grantUsername.trim()}
                      className="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-[#d4af37]/50 bg-[#0e1525] px-3.5 py-2 text-xs font-semibold text-[#d4af37] hover:bg-[#d4af37] hover:text-[#090d16] disabled:opacity-50 cursor-pointer"
                    >
                      <UserPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{grantingAccess ? 'Habilitando...' : 'Dar Acceso al Evento'}</span>
                    </button>
                  </form>
                )}

                {/* Registrations Approval Queue */}
                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Solicitudes e Inscritos ({eventRegs.length})
                  </h4>
                  {eventRegs.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Nadie ha solicitado acceso aún. Puedes aprobar solicitudes desde WhatsApp o agregar participantes arriba.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#0e1525] px-3">
                      {eventRegs.map((reg) => (
                        <div
                          key={reg.uid}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-white">@{reg.username}</span>{' '}
                            <span className="text-slate-400">
                              ({reg.rank_title} · {reg.points} pts)
                            </span>
                            <p className="text-[11px] text-slate-500">{reg.note}</p>
                          </div>

                          <div className="flex items-center gap-2">
                            <span
                              className={`font-semibold ${
                                reg.status === 'CHAMPION'
                                  ? 'text-[#d4af37]'
                                  : reg.status === 'APPROVED'
                                  ? 'text-emerald-400'
                                  : reg.status === 'PENDING'
                                  ? 'text-amber-300'
                                  : 'text-slate-400'
                              }`}
                            >
                              {reg.status}
                            </span>
                            {reg.status === 'PENDING' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void adminSetEventRegistrationStatus(
                                      selectedEvent,
                                      reg,
                                      'APPROVED'
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-[#090d16] hover:bg-emerald-400 cursor-pointer"
                                >
                                  <Check className="h-3 w-3" />
                                  <span>Aprobar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void adminSetEventRegistrationStatus(
                                      selectedEvent,
                                      reg,
                                      'REJECTED'
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300 hover:bg-red-950/40 cursor-pointer"
                                >
                                  <X className="h-3 w-3" />
                                  <span>Rechazar</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Brackets Summary */}
                {eventBrackets.length > 0 && (
                  <div className="space-y-2.5 border-t border-slate-800 pt-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#d4af37]">
                      Llaves Generadas ({eventBrackets.length})
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {eventBrackets.map((b) => (
                        <div
                          key={b.id}
                          className="rounded-lg border border-slate-800 bg-[#0e1525] p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-[#d4af37]">{b.round_label}</span>
                            <span className="text-slate-400">{b.match_code || 'BYE'}</span>
                          </div>
                          <p className="font-semibold text-white">
                            @{b.player_a_username} vs{' '}
                            {b.player_b_uid ? `@${b.player_b_username}` : 'PASE DIRECTO'}
                          </p>
                          <p className="text-[11px] text-slate-400">{b.strategy_reason}</p>
                          {b.winner_username && (
                            <p className="text-[11px] font-semibold text-emerald-400">
                              Ganador: @{b.winner_username}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Users Table with Live Score Editor */}
      <section className="min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0e1525] p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-judicial text-2xl font-bold text-white">
            Litigantes Registrados ({data?.users.length ?? 0})
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Edita el puntaje de cualquier litigante directamente y su rango y panel se actualizarán en tiempo real.
          </p>
        </div>

        <div className="overflow-x-auto -mx-1 px-1">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-3 pr-4 font-semibold">Nombres y Apellidos</th>
                <th className="py-3 pr-4 font-semibold">Usuario</th>
                <th className="py-3 pr-4 font-semibold">Celular</th>
                <th className="py-3 pr-4 font-semibold">Correo Electrónico</th>
                <th className="py-3 pr-4 font-semibold">Rango</th>
                <th className="py-3 pr-4 font-semibold">Editar Puntaje</th>
                <th className="py-3 pr-4 font-semibold">Estado</th>
                <th className="py-3 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {data?.users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-900/40">
                  <td className="py-3 pr-4 text-slate-200 font-medium">
                    {u.full_name || '—'}
                  </td>
                  <td className="py-3 pr-4 font-semibold text-white whitespace-nowrap">
                    @{u.username}{' '}
                    {u.role === 'ADMIN' && (
                      <span className="text-[#d4af37] font-mono ml-1">(ADMIN)</span>
                    )}
                  </td>
                  <td className="py-3 pr-4 text-emerald-300 font-mono text-[11px] whitespace-nowrap">
                    {u.phone_number || '—'}
                  </td>
                  <td className="py-3 pr-4 text-slate-300 font-mono text-[11px]">
                    {u.email || '—'}
                  </td>
                  <td className="py-3 pr-4 text-slate-300 whitespace-nowrap">{u.rank_title}</td>
                  <td className="py-3 pr-4 whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <label htmlFor={`score-${u.id}`} className="sr-only">
                        Puntaje de {u.username}
                      </label>
                      <input
                        id={`score-${u.id}`}
                        type="number"
                        min={0}
                        max={1000000}
                        value={scoreDrafts[u.id] ?? String(u.points)}
                        onChange={(e) =>
                          setScoreDrafts((prev) => ({ ...prev, [u.id]: e.target.value }))
                        }
                        className="w-24 rounded border border-slate-700 bg-[#090d16] px-2 py-1 font-mono text-xs text-[#d4af37] tabular-nums focus:border-[#d4af37] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={savingScoreId === u.id}
                        onClick={() => void handleSaveUserScore(u)}
                        className="rounded border border-[#d4af37]/50 bg-[#090d16] px-2.5 py-1 text-[11px] font-semibold text-[#d4af37] hover:bg-[#d4af37] hover:text-[#090d16] disabled:opacity-50 cursor-pointer"
                      >
                        {savingScoreId === u.id ? '...' : 'Guardar'}
                      </button>
                    </div>
                  </td>
                  <td className="py-3 pr-4 text-slate-300 whitespace-nowrap">
                    {u.is_banned ? 'Suspendido' : u.online ? 'En línea' : 'Activo'} ·{' '}
                    {u.is_premium ? 'Premium' : 'Estándar'}
                  </td>
                  <td className="py-3 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleToggleUserFlag(u, { is_premium: u.is_premium !== 1 })
                        }
                        className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-[#d4af37] cursor-pointer whitespace-nowrap"
                      >
                        <Crown className="h-3 w-3 text-[#d4af37]" aria-hidden="true" />
                        <span>{u.is_premium ? 'Quitar Premium' : 'Dar Premium'}</span>
                      </button>

                      {u.role !== 'ADMIN' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              handleToggleUserFlag(u, { is_banned: u.is_banned !== 1 })
                            }
                            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                              u.is_banned
                                ? 'border-emerald-500/50 text-emerald-300 hover:bg-emerald-950/40'
                                : 'border-red-500/40 text-red-300 hover:bg-red-950/40'
                            }`}
                          >
                            <Ban className="h-3 w-3" aria-hidden="true" />
                            <span>{u.is_banned ? 'Reactivar' : 'Suspender'}</span>
                          </button>

                          {confirmDeleteUserId === u.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingUserId === u.id}
                                onClick={() => handleDeleteUser(u)}
                                className="rounded bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-500 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                              >
                                {deletingUserId === u.id ? 'Eliminando...' : 'Confirmar'}
                              </button>
                              <button
                                type="button"
                                disabled={deletingUserId === u.id}
                                onClick={() => setConfirmDeleteUserId(null)}
                                className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUserId(u.id)}
                              className="inline-flex items-center gap-1 rounded border border-red-500/40 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-950/50 cursor-pointer whitespace-nowrap"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                              <span>Eliminar</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Matches Table */}
      <section className="min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0e1525] p-5 sm:p-6 space-y-4">
        <h2 className="font-judicial text-2xl font-bold text-white">
          Registro de Audiencias ({data?.matches.length ?? 0})
        </h2>

        {!data || data.matches.length === 0 ? (
          <p className="text-xs text-slate-500">No existen audiencias registradas aún.</p>
        ) : (
          <div className="overflow-x-auto -mx-1 px-1">
            <table className="w-full min-w-[620px] text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-3 pr-4 font-semibold">Código</th>
                  <th className="py-3 pr-4 font-semibold">Expediente</th>
                  <th className="py-3 pr-4 font-semibold">Rama</th>
                  <th className="py-3 pr-4 font-semibold">Estado</th>
                  <th className="py-3 font-semibold text-right">Fallo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {data.matches.map((m) => (
                  <tr key={m.id}>
                    <td className="py-3 pr-4 font-mono text-[#d4af37]">{m.code}</td>
                    <td className="py-3 pr-4 text-white font-medium">{m.case_title}</td>
                    <td className="py-3 pr-4 text-slate-300">
                      {m.legal_branch} · {m.mode}
                    </td>
                    <td className="py-3 pr-4 text-slate-300">{m.status}</td>
                    <td className="py-3 text-right font-mono text-slate-200">
                      {m.winner_team ? `Equipo ${m.winner_team}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
