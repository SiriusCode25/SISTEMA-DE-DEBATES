import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  Check,
  Crown,
  Gavel,
  History,
  MessageCircle,
  MessageSquareWarning,
  Plus,
  Search,
  Send,
  Shuffle,
  Sparkles,
  Swords,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  cancelMatchRoom,
  cancelRandomMatchmaking,
  createMatchRoom,
  enterRandomMatchmaking,
  heartbeatMatchmakingTicket,
  joinMatchRoom,
  respondFriendRequest,
  respondMatchInvite,
  searchPublicProfiles,
  sendChallengeInvite,
  sendFriendRequest,
  submitUserFeedback,
  subscribeLobbySocial,
  subscribeMyFeedback,
  subscribeMyMatchmakingTicket,
  subscribeSpecialEvents,
  subscribeWaitingQueueCounts,
} from '../lib/store';
import {
  getNextRankInfo,
  LEGAL_BRANCHES,
  type FeedbackCategory,
  type LegalBranch,
  type MatchKind,
  type MatchMode,
} from '../shared/rules';
import type {
  FeedbackItem,
  MatchInviteItem,
  MatchmakingTicket,
  SocialSyncResponse,
  SpecialEvent,
} from '../types';

interface DashboardPageProps {
  onNavigate: (path: string) => void;
  onOpenPremium: () => void;
}

interface SearchUserItem {
  id: string;
  username: string;
  points: number;
  rank_title: string;
  is_premium: number;
  online: boolean;
  relation: 'NONE' | 'ACCEPTED' | 'PENDING_OUT' | 'PENDING_IN';
  friendshipId: string | null;
}

export function DashboardPage({ onNavigate, onOpenPremium }: DashboardPageProps) {
  const { user, setUser } = useAuth();
  const [syncData, setSyncData] = useState<SocialSyncResponse | null>(null);
  const [loadError, setLoadError] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Create match form
  const [mode, setMode] = useState<MatchMode>('1v1');
  const [legalBranch, setLegalBranch] = useState<LegalBranch>('Penal');
  const [isPublic, setIsPublic] = useState(true);
  const [creatingMatch, setCreatingMatch] = useState(false);

  // Random Matchmaking state
  const [randMode, setRandMode] = useState<MatchMode>('1v1');
  const [randBranch, setRandBranch] = useState<string>('Aleatoria');
  const [enteringQueue, setEnteringQueue] = useState(false);
  const [myTicket, setMyTicket] = useState<MatchmakingTicket | null>(null);
  const [queueCounts, setQueueCounts] = useState<{ total1v1: number; total2v2: number }>({
    total1v1: 0,
    total2v2: 0,
  });
  const matchedNavigatedRef = useRef<string>('');

  // Special events banner
  const [activeEvents, setActiveEvents] = useState<SpecialEvent[]>([]);

  // History filter
  const [historyFilter, setHistoryFilter] = useState<'ALL' | MatchKind>('ALL');

  // Join by code
  const [roomCode, setRoomCode] = useState('');
  const [joiningRoom, setJoiningRoom] = useState(false);

  // Search users & friends
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchUserItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [sendingFriendId, setSendingFriendId] = useState<string | null>(null);
  const [respondingFriendId, setRespondingFriendId] = useState<string | null>(null);
  const [invitingUserId, setInvitingUserId] = useState<string | null>(null);
  const [showNoWhatsappModal, setShowNoWhatsappModal] = useState(false);

  // Room cancellation & Complaints/Suggestions box
  const [confirmCancelMatchId, setConfirmCancelMatchId] = useState<string | null>(null);
  const [cancellingMatchId, setCancellingMatchId] = useState<string | null>(null);
  const [fbCategory, setFbCategory] = useState<FeedbackCategory>('SUGERENCIA');
  const [fbSubject, setFbSubject] = useState('');
  const [fbMessage, setFbMessage] = useState('');
  const [sendingFeedback, setSendingFeedback] = useState(false);
  const [myFeedback, setMyFeedback] = useState<FeedbackItem[]>([]);

  const latestUserRef = useRef(user);
  useEffect(() => {
    latestUserRef.current = user;
  }, [user]);

  useEffect(() => {
    const startUser = latestUserRef.current;
    if (!startUser) return;
    const unsub = subscribeLobbySocial(
      startUser,
      (data) => {
        setSyncData(data);
        setUser(data.user);
        setLoadError('');
      },
      (errMsg) => setLoadError(errMsg)
    );
    return () => unsub();
  }, [setUser, user?.id]);

  // Subscribe to random matchmaking queue + own ticket + active special events + own feedback
  useEffect(() => {
    if (!user?.id) return;
    const unsubTicket = subscribeMyMatchmakingTicket(user.id, setMyTicket);
    const unsubCounts = subscribeWaitingQueueCounts(setQueueCounts);
    const unsubEvents = subscribeSpecialEvents(false, setActiveEvents);
    const unsubFeedback = subscribeMyFeedback(user.id, setMyFeedback);
    return () => {
      unsubTicket();
      unsubCounts();
      unsubEvents();
      unsubFeedback();
    };
  }, [user?.id]);

  // Keep random matchmaking ticket alive every 15s while WAITING
  useEffect(() => {
    if (!user?.id || myTicket?.status !== 'WAITING') return;
    const t = window.setInterval(() => {
      void heartbeatMatchmakingTicket(user.id);
    }, 15_000);
    return () => window.clearInterval(t);
  }, [myTicket?.status, user?.id]);

  // Auto-join & enter courtroom when random matchmaking pairs us
  useEffect(() => {
    const activeUser = latestUserRef.current;
    if (
      !activeUser ||
      myTicket?.status !== 'MATCHED' ||
      !myTicket.match_id ||
      matchedNavigatedRef.current === myTicket.match_id
    ) {
      return;
    }
    matchedNavigatedRef.current = myTicket.match_id;
    void joinMatchRoom(activeUser, { matchId: myTicket.match_id })
      .then((mId) => {
        onNavigate(`/match/${mId}`);
      })
      .catch(() => {
        matchedNavigatedRef.current = '';
      });
  }, [myTicket?.match_id, myTicket?.status, onNavigate]);

  const currentUser = syncData?.user ?? user;
  if (!currentUser) return null;

  const handleCreateMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingMatch(true);
    setActionMsg('');
    try {
      const data = await createMatchRoom(currentUser, { mode, legalBranch, isPublic });
      onNavigate(`/match/${data.matchId}`);
    } catch (err) {
      setActionMsg(
        err instanceof Error ? err.message : 'Error al crear la sala jurídica.'
      );
    } finally {
      setCreatingMatch(false);
    }
  };

  const handleEnterRandomQueue = async () => {
    setEnteringQueue(true);
    setActionMsg('');
    try {
      matchedNavigatedRef.current = '';
      const res = await enterRandomMatchmaking(currentUser, {
        mode: randMode,
        legalBranch: randBranch,
      });
      if (res.matchedMatchId) {
        matchedNavigatedRef.current = res.matchedMatchId;
        onNavigate(`/match/${res.matchedMatchId}`);
      }
    } catch (err) {
      setActionMsg(
        err instanceof Error ? err.message : 'No se pudo iniciar el emparejamiento aleatorio.'
      );
    } finally {
      setEnteringQueue(false);
    }
  };

  const handleJoinMatch = async (payload: { matchId?: string; code?: string }) => {
    setJoiningRoom(true);
    setActionMsg('');
    try {
      const matchId = await joinMatchRoom(currentUser, payload);
      onNavigate(`/match/${matchId}`);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'No se pudo ingresar a la sala.');
    } finally {
      setJoiningRoom(false);
    }
  };

  const handleSearchUsers = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMsg('');
    setSuccessMsg('');
    if (!searchQuery.trim()) {
      setSearchResults([]);
      setHasSearched(false);
      return;
    }
    setSearching(true);
    try {
      const results = await searchPublicProfiles(searchQuery, currentUser.id, {
        friends: syncData?.friends ?? [],
        incomingRequests: syncData?.incomingRequests ?? [],
        outgoingRequests: syncData?.outgoingRequests ?? [],
      });
      setSearchResults(results);
      setHasSearched(true);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Error al buscar litigantes.');
    } finally {
      setSearching(false);
    }
  };

  const handleSendFriendRequest = async (target: SearchUserItem) => {
    setSendingFriendId(target.id);
    setActionMsg('');
    setSuccessMsg('');
    try {
      await sendFriendRequest(currentUser, { id: target.id, username: target.username });
      setSearchResults((prev) =>
        prev.map((u) => (u.id === target.id ? { ...u, relation: 'PENDING_OUT' } : u))
      );
      setSuccessMsg(`Solicitud de amistad enviada a @${target.username}.`);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Error al enviar solicitud de amistad.');
    } finally {
      setSendingFriendId(null);
    }
  };

  const handleRespondFriend = async (
    friendshipId: string,
    action: 'ACCEPT' | 'REJECT',
    usernameLabel?: string
  ) => {
    setRespondingFriendId(friendshipId);
    setActionMsg('');
    setSuccessMsg('');
    try {
      await respondFriendRequest(friendshipId, action);
      setSuccessMsg(
        action === 'ACCEPT'
          ? `Ahora eres amigo de ${usernameLabel ? `@${usernameLabel}` : 'este litigante'}.`
          : 'Solicitud de amistad eliminada.'
      );
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Error al responder solicitud.');
    } finally {
      setRespondingFriendId(null);
    }
  };

  const handleChallengeFriend = async (friendId: string, challengeMode: MatchMode) => {
    setInvitingUserId(friendId);
    setActionMsg('');
    try {
      const matchId = await sendChallengeInvite(currentUser, {
        targetUserId: friendId,
        mode: challengeMode,
        legalBranch,
      });
      onNavigate(`/match/${matchId}`);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'No se pudo enviar el reto.');
    } finally {
      setInvitingUserId(null);
    }
  };

  const handleRespondInvite = async (invite: MatchInviteItem, action: 'ACCEPT' | 'DECLINE') => {
    try {
      const matchId = await respondMatchInvite(currentUser, invite, action);
      if (action === 'ACCEPT' && matchId) {
        onNavigate(`/match/${matchId}`);
      }
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Error al responder invitación.');
    }
  };

  const handleCancelActiveRoom = async (matchId: string) => {
    setCancellingMatchId(matchId);
    setActionMsg('');
    setSuccessMsg('');
    try {
      await cancelMatchRoom(matchId, currentUser);
      setConfirmCancelMatchId(null);
      setSuccessMsg('Sala cancelada correctamente.');
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'No se pudo cancelar la sala.');
    } finally {
      setCancellingMatchId(null);
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingFeedback(true);
    setActionMsg('');
    setSuccessMsg('');
    try {
      await submitUserFeedback(currentUser, {
        category: fbCategory,
        subject: fbSubject,
        message: fbMessage,
      });
      setFbSubject('');
      setFbMessage('');
      setSuccessMsg(
        fbCategory === 'QUEJA'
          ? 'Tu queja fue enviada al Administrador.'
          : 'Tu sugerencia fue enviada al Administrador.'
      );
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'No se pudo enviar tu mensaje.');
    } finally {
      setSendingFeedback(false);
    }
  };

  const rankInfo = getNextRankInfo(currentUser.points);
  const filteredHistory = (syncData?.myRecentMatches ?? []).filter((rm) =>
    historyFilter === 'ALL' ? true : (rm.match_kind ?? 'STANDARD') === historyFilter
  );
  const whatsappGroupUrl = (syncData?.whatsapp_group_url || '').trim();

  return (
    <main className="mx-auto max-w-[1440px] px-4 py-6 sm:py-8 sm:px-8 space-y-6 sm:space-y-8">
      {/* Top Profile & Rank Banner */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 sm:gap-6">
          <div className="flex items-center gap-4 min-w-0">
            <img
              src="/src/assets/images/emblem_scales_peru_1797299864301.jpg"
              alt="Emblema de rango judicial"
              referrerPolicy="no-referrer"
              className="h-14 w-14 sm:h-16 sm:w-16 rounded-xl border border-[#d4af37]/30 object-cover shrink-0"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                <span className="font-mono font-semibold text-[#d4af37] truncate max-w-full">
                  @{currentUser.username}
                </span>
                <span aria-hidden="true">·</span>
                <span>{currentUser.is_premium ? 'Miembro Premium' : 'Plan Estándar'}</span>
                {currentUser.role === 'ADMIN' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#d4af37] font-semibold">Administrador</span>
                  </>
                )}
              </div>
              <h1 className="font-judicial text-2xl sm:text-3xl font-bold text-white mt-0.5 break-words">
                {currentUser.rank_title}
              </h1>
            </div>
          </div>

          <div className="flex flex-col xl:flex-row xl:items-center gap-4 sm:gap-5 w-full lg:w-auto">
            <div className="w-full sm:min-w-[260px] space-y-1.5">
              <div className="flex items-center justify-between gap-4 text-xs">
                <span className="text-slate-400 min-w-0 truncate">
                  {rankInfo.nextTitle
                    ? `Próximo: ${rankInfo.nextTitle}`
                    : 'Rango máximo alcanzado'}
                </span>
                <span className="font-mono font-semibold text-[#d4af37] tabular-nums shrink-0">
                  {currentUser.points} pts
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-[#d4af37] transition-all"
                  style={{ width: `${rankInfo.progressPercent}%` }}
                />
              </div>
              {rankInfo.nextTitle && (
                <p className="text-[11px] text-slate-500 tabular-nums">
                  Faltan {rankInfo.pointsNeeded} puntos para ascender
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
              {whatsappGroupUrl ? (
                <a
                  href={whatsappGroupUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-center text-xs font-bold text-[#090d16] hover:bg-emerald-400 transition-colors"
                >
                  <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Unirse al Grupo de WhatsApp</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowNoWhatsappModal(true)}
                  className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-4 py-2.5 text-center text-xs font-bold text-emerald-300 hover:bg-emerald-500 hover:text-[#090d16] transition-colors cursor-pointer"
                >
                  <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Unirse al Grupo de WhatsApp</span>
                </button>
              )}

              {currentUser.is_premium === 0 && (
                <button
                  type="button"
                  onClick={onOpenPremium}
                  className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-[#d4af37]/60 bg-[#d4af37]/10 px-4 py-2.5 text-center text-xs font-bold text-[#d4af37] hover:bg-[#d4af37] hover:text-[#090d16] transition-colors cursor-pointer"
                >
                  <Crown className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Desbloquear Habilidades</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Active Special Event Quick Banner */}
      {activeEvents.length > 0 && (
        <section className="rounded-xl border border-[#d4af37]/60 bg-gradient-to-r from-[#1a150b] via-[#131b2e] to-[#0e1525] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="rounded-lg border border-[#d4af37]/40 bg-[#d4af37]/15 p-2.5 text-[#d4af37] shrink-0">
              <Trophy className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-[#d4af37]">
                Evento Especial Activo · Eliminación Estratégica IA ({activeEvents.length})
              </p>
              <h2 className="font-judicial text-xl font-bold text-white mt-0.5 break-words">
                {activeEvents[0].title}
              </h2>
              <p className="text-xs text-slate-300 mt-0.5 break-words">
                Premio Mayor: <strong className="text-white">{activeEvents[0].prize_description}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/events')}
            className="w-full sm:w-auto rounded-lg bg-[#d4af37] px-5 py-2.5 text-center text-xs font-bold text-[#090d16] hover:bg-[#e5c453] cursor-pointer shrink-0"
          >
            Ver Eventos e Inscribirme
          </button>
        </section>
      )}

      {(loadError || actionMsg) && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-xs text-red-200"
        >
          <span>{loadError || actionMsg}</span>
          <button
            type="button"
            onClick={() => {
              setLoadError('');
              setActionMsg('');
            }}
            aria-label="Descartar aviso"
            className="text-red-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-center justify-between rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-200"
        >
          <span>{successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg('')}
            aria-label="Cerrar confirmación"
            className="text-emerald-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Incoming Invites & Active Matches */}
      {syncData && (syncData.incomingInvites.length > 0 || syncData.myActiveMatches.length > 0) && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {syncData.incomingInvites.map((inv) => (
            <div
              key={inv.invite_id}
              className="min-w-0 rounded-xl border border-[#d4af37]/50 bg-[#141b2d] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#d4af37]">
                  Invitación a Audiencia · {inv.mode} · {inv.legal_branch}
                </p>
                <p className="text-sm font-semibold text-white mt-0.5 break-words">
                  @{inv.sender_username} te invita ({inv.team === 'A' ? 'Equipo A Favor' : 'Duelo En Contra'})
                </p>
                <p className="text-xs text-slate-400 line-clamp-1 mt-0.5">{inv.case_title}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleRespondInvite(inv, 'DECLINE')}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
                >
                  Rechazar
                </button>
                <button
                  type="button"
                  onClick={() => handleRespondInvite(inv, 'ACCEPT')}
                  className="rounded-lg bg-[#d4af37] px-3.5 py-1.5 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] cursor-pointer"
                >
                  Aceptar Sala
                </button>
              </div>
            </div>
          ))}

          {syncData.myActiveMatches.map((m) => (
            <div
              key={m.id}
              className="min-w-0 rounded-xl border border-emerald-500/40 bg-[#0e1a24] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-emerald-400">
                  {m.match_kind === 'EVENT'
                    ? 'Duelo de Evento Especial'
                    : m.match_kind === 'RANDOM'
                    ? 'Sala Aleatoria Emparejada'
                    : 'Tu Sala Activa'}{' '}
                  · {m.code} · {m.mode} · {m.legal_branch}
                </p>
                <p className="text-sm font-semibold text-white mt-0.5 line-clamp-1">
                  {m.case_title}
                </p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Estado: {m.status === 'WAITING' ? 'En Sala de Espera' : `Audiencia en Fase ${m.current_phase}`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {m.match_kind !== 'EVENT' && (m.status === 'WAITING' || m.status === 'ACTIVE') && (
                  confirmCancelMatchId === m.id ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={cancellingMatchId === m.id}
                        onClick={() => void handleCancelActiveRoom(m.id)}
                        className="rounded-lg bg-red-600 px-3 py-2 text-[11px] font-bold text-white hover:bg-red-500 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        {cancellingMatchId === m.id ? 'Cancelando...' : 'Sí, cancelar'}
                      </button>
                      <button
                        type="button"
                        disabled={cancellingMatchId === m.id}
                        onClick={() => setConfirmCancelMatchId(null)}
                        className="rounded-lg border border-slate-700 px-2.5 py-2 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmCancelMatchId(m.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs font-semibold text-red-300 hover:bg-red-950/60 cursor-pointer whitespace-nowrap"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Cancelar Sala</span>
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => onNavigate(`/match/${m.id}`)}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-[#090d16] hover:bg-emerald-400 cursor-pointer whitespace-nowrap"
                >
                  Reingresar a Sala
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Main Workspace Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8">
        {/* Left 7 Columns: Random Matchmaking, Create Room, Open Salas & Full History */}
        <div className="lg:col-span-7 min-w-0 space-y-6">
          {/* Random Matchmaking Card */}
          <section className="rounded-xl border border-[#d4af37]/40 bg-gradient-to-br from-[#12192c] to-[#0e1525] p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold text-[#d4af37]">
                  <Shuffle className="h-4 w-4" aria-hidden="true" />
                  <span>EMPAREJAMIENTO ALEATORIO EN VIVO</span>
                </div>
                <h2 className="font-judicial text-2xl font-bold text-white mt-1">
                  Sala Aleatoria con Otro Litigante
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Pulsa un botón y el sistema te empareja automáticamente con otro abogado en espera, genera un caso inédito y guarda todo en tu historial.
                </p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#090d16] px-3 py-2 text-[11px] text-slate-300 tabular-nums shrink-0">
                En espera ahora:{' '}
                <strong className="text-[#d4af37]">{queueCounts.total1v1}</strong> (1v1) ·{' '}
                <strong className="text-[#d4af37]">{queueCounts.total2v2}</strong> (2v2)
              </div>
            </div>

            {myTicket?.status === 'WAITING' ? (
              <div className="rounded-xl border border-amber-500/40 bg-[#1a1810] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-[#d4af37] flex items-center gap-2">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>
                      Buscando oponente aleatorio ({myTicket.mode} · {myTicket.legal_branch})...
                    </span>
                  </p>
                  <p className="text-xs text-slate-300">
                    En cuanto otro litigante haga clic en Emparejamiento Aleatorio, ambos entrarán automáticamente a la sala.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void cancelRandomMatchmaking(currentUser.id)}
                  className="rounded-lg border border-slate-700 bg-[#090d16] px-4 py-2 text-xs font-semibold text-slate-200 hover:border-red-400 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                >
                  Cancelar búsqueda
                </button>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                <div className="sm:w-36">
                  <label
                    htmlFor="rand-mode"
                    className="block text-xs font-semibold text-slate-300 mb-1"
                  >
                    Modalidad
                  </label>
                  <select
                    id="rand-mode"
                    value={randMode}
                    onChange={(e) => setRandMode(e.target.value as MatchMode)}
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  >
                    <option value="1v1">Duelo 1v1</option>
                    <option value="2v2">Duplas 2v2</option>
                  </select>
                </div>

                <div className="flex-1">
                  <label
                    htmlFor="rand-branch"
                    className="block text-xs font-semibold text-slate-300 mb-1"
                  >
                    Rama Jurídica
                  </label>
                  <select
                    id="rand-branch"
                    value={randBranch}
                    onChange={(e) => setRandBranch(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  >
                    <option value="Aleatoria">Cualquier Rama (Más rápido)</option>
                    {LEGAL_BRANCHES.map((branch) => (
                      <option key={branch} value={branch}>
                        {branch}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  disabled={enteringQueue}
                  onClick={() => void handleEnterRandomQueue()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#d4af37] px-5 py-2.5 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Shuffle className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {enteringQueue ? 'Emparejando...' : 'Buscar Sala Aleatoria'}
                  </span>
                </button>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-5">
            <div>
              <h2 className="font-judicial text-2xl font-bold text-white">
                Abrir Nueva Sala de Juicio
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                La IA generará un expediente peruano inédito evitando repetir casos previos.
              </p>
            </div>

            <form onSubmit={handleCreateMatch} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="match-mode"
                    className="block text-xs font-semibold text-slate-300 mb-1.5"
                  >
                    Modalidad
                  </label>
                  <select
                    id="match-mode"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as MatchMode)}
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  >
                    <option value="1v1">Duelo 1v1</option>
                    <option value="2v2">Duplas 2v2</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="match-branch"
                    className="block text-xs font-semibold text-slate-300 mb-1.5"
                  >
                    Rama del Derecho
                  </label>
                  <select
                    id="match-branch"
                    value={legalBranch}
                    onChange={(e) => setLegalBranch(e.target.value as LegalBranch)}
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  >
                    {LEGAL_BRANCHES.map((branch) => (
                      <option key={branch} value={branch}>
                        {branch}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="match-visibility"
                    className="block text-xs font-semibold text-slate-300 mb-1.5"
                  >
                    Acceso de Sala
                  </label>
                  <select
                    id="match-visibility"
                    value={isPublic ? 'public' : 'private'}
                    onChange={(e) => setIsPublic(e.target.value === 'public')}
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2.5 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  >
                    <option value="public">Pública (Lobby abierto)</option>
                    <option value="private">Privada (Por código o reto)</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={creatingMatch}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#d4af37] px-5 py-2.5 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>
                  {creatingMatch
                    ? 'Redactando expediente único con IA...'
                    : 'Crear Sala con Caso Único'}
                </span>
              </button>
            </form>
          </section>

          {/* Join by Code & Open Public Rooms */}
          <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-judicial text-2xl font-bold text-white">
                  Salas Abiertas para Litigar
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Únete a una audiencia abierta o ingresa un código de sala privada.
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (roomCode.trim()) void handleJoinMatch({ code: roomCode.trim() });
                }}
                className="flex w-full sm:w-auto items-center gap-2"
              >
                <label htmlFor="join-code-input" className="sr-only">
                  Código de sala
                </label>
                <input
                  id="join-code-input"
                  type="text"
                  maxLength={8}
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="CÓDIGO"
                  className="flex-1 sm:flex-initial sm:w-28 rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-xs uppercase text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={joiningRoom || !roomCode.trim()}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:border-[#d4af37] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  Entrar
                </button>
              </form>
            </div>

            {!syncData ? (
              <p className="text-xs text-slate-400 py-4">Cargando salas disponibles...</p>
            ) : syncData.openMatches.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 py-8 text-center">
                <Gavel className="mx-auto h-6 w-6 text-slate-600" aria-hidden="true" />
                <p className="mt-2 text-sm text-slate-400">
                  No hay salas públicas en espera en este momento.
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Usa el Emparejamiento Aleatorio, crea una sala o reta directamente a un amigo.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-800">
                {syncData.openMatches.map((m) => {
                  const maxPlayers = m.mode === '2v2' ? 4 : 2;
                  return (
                    <div
                      key={m.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                          <span className="font-mono text-[#d4af37]">{m.code}</span>
                          <span aria-hidden="true">·</span>
                          <span>{m.legal_branch}</span>
                          <span aria-hidden="true">·</span>
                          <span>{m.mode}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {m.participant_count}/{maxPlayers} litigantes
                          </span>
                        </div>
                        <h3 className="text-sm font-semibold text-white">{m.case_title}</h3>
                        <p className="text-xs text-slate-400">
                          Anfitrión: @{m.host_username || 'litigante'} ({m.host_rank || 'Estudiante'})
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={joiningRoom}
                        onClick={() => handleJoinMatch({ matchId: m.id })}
                        className="rounded-lg bg-[#d4af37] px-4 py-2 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Unirse a Sala
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Complete Filterable Match History */}
          {syncData && syncData.myRecentMatches.length > 0 && (
            <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
                  <h2 className="font-judicial text-xl font-bold text-white">
                    Historial Completo de Audiencias ({syncData.myRecentMatches.length})
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {(
                    [
                      { id: 'ALL', label: 'Todas' },
                      { id: 'STANDARD', label: 'Normales' },
                      { id: 'RANDOM', label: 'Aleatorias' },
                      { id: 'EVENT', label: 'Eventos' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setHistoryFilter(tab.id)}
                      className={`rounded-lg border px-2.5 py-1 font-semibold cursor-pointer transition-colors ${
                        historyFilter === tab.id
                          ? 'border-[#d4af37] bg-[#d4af37]/15 text-[#d4af37]'
                          : 'border-slate-700 bg-[#090d16] text-slate-400 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredHistory.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">
                  No hay audiencias registradas en esta categoría todavía.
                </p>
              ) : (
                <div className="divide-y divide-slate-800 max-h-[420px] overflow-y-auto pr-1">
                  {filteredHistory.map((rm) => {
                    const won = rm.winner_team === rm.team;
                    const draw = rm.winner_team === 'DRAW';
                    const kindLabel =
                      rm.match_kind === 'RANDOM'
                        ? 'Aleatoria'
                        : rm.match_kind === 'EVENT'
                        ? 'Evento Especial'
                        : 'Normal';
                    return (
                      <div
                        key={rm.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span
                              className={`font-semibold ${
                                rm.match_kind === 'EVENT'
                                  ? 'text-[#d4af37]'
                                  : rm.match_kind === 'RANDOM'
                                  ? 'text-sky-300'
                                  : 'text-slate-400'
                              }`}
                            >
                              {kindLabel}
                            </span>
                            <span className="text-slate-600">·</span>
                            <span className="text-slate-400">{rm.mode}</span>
                          </div>
                          <p className="text-sm font-medium text-white truncate">
                            {rm.case_title}
                          </p>
                          <p className="text-xs text-slate-400">
                            {rm.legal_branch} · Equipo {rm.team} ·{' '}
                            {draw ? 'Empate' : won ? 'Victoria' : 'Derrota'}
                          </p>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <span
                            className={`font-mono text-xs font-semibold tabular-nums ${
                              rm.points_delta >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {rm.points_delta >= 0 ? `+${rm.points_delta}` : rm.points_delta} pts
                          </span>
                          <button
                            type="button"
                            onClick={() => onNavigate(`/match/${rm.id}`)}
                            className="text-xs font-semibold text-[#d4af37] hover:underline cursor-pointer whitespace-nowrap"
                          >
                            Ver Fallo
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>

        {/* Right 5 Columns: Social, Friends & Leaderboard */}
        <div className="lg:col-span-5 min-w-0 space-y-6">
          {/* Search & Add Friends */}
          <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-judicial text-2xl font-bold text-white">
                Red de Amigos y Litigantes
              </h2>
              <Users className="h-5 w-5 text-[#d4af37]" aria-hidden="true" />
            </div>

            <form onSubmit={handleSearchUsers} className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                  aria-hidden="true"
                />
                <label htmlFor="search-users-input" className="sr-only">
                  Buscar por @username
                </label>
                <input
                  id="search-users-input"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchQuery(val);
                    if (!val.trim()) {
                      setSearchResults([]);
                      setHasSearched(false);
                    }
                  }}
                  placeholder="Buscar @username..."
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={searching}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:border-[#d4af37] cursor-pointer whitespace-nowrap"
              >
                {searching ? 'Buscando...' : 'Buscar'}
              </button>
            </form>

            {hasSearched && searchResults.length === 0 && (
              <p className="text-xs text-slate-400 border-t border-slate-800 pt-3">
                No se encontraron litigantes con ese @username.
              </p>
            )}

            {searchResults.length > 0 && (
              <div className="divide-y divide-slate-800 border-t border-slate-800 pt-3">
                {searchResults.map((u) => {
                  const liveAccepted = syncData?.friends.find((f) => f.id === u.id);
                  const liveIn = syncData?.incomingRequests.find((r) => r.user_id === u.id);
                  const liveOut = syncData?.outgoingRequests.find((r) => r.user_id === u.id);

                  const relation = liveAccepted
                    ? 'ACCEPTED'
                    : liveIn
                    ? 'PENDING_IN'
                    : liveOut
                    ? 'PENDING_OUT'
                    : 'NONE';
                  const friendshipId =
                    liveAccepted?.friendship_id ||
                    liveIn?.friendship_id ||
                    liveOut?.friendship_id ||
                    u.friendshipId;

                  return (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">
                          @{u.username}
                        </p>
                        <p className="text-xs text-slate-400 truncate">
                          {u.rank_title} · <span className="font-mono tabular-nums">{u.points} pts</span>
                        </p>
                      </div>
                      {relation === 'NONE' && (
                        <button
                          type="button"
                          disabled={sendingFriendId === u.id}
                          onClick={() => handleSendFriendRequest(u)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#d4af37] px-3 py-1.5 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{sendingFriendId === u.id ? 'Enviando...' : 'Agregar'}</span>
                        </button>
                      )}
                      {relation === 'PENDING_OUT' && (
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs text-slate-400">Pendiente</span>
                          {friendshipId && (
                            <button
                              type="button"
                              disabled={respondingFriendId === friendshipId}
                              onClick={() =>
                                handleRespondFriend(friendshipId, 'REJECT', u.username)
                              }
                              className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                            >
                              Cancelar
                            </button>
                          )}
                        </div>
                      )}
                      {relation === 'PENDING_IN' && friendshipId && (
                        <button
                          type="button"
                          disabled={respondingFriendId === friendshipId}
                          onClick={() =>
                            handleRespondFriend(friendshipId, 'ACCEPT', u.username)
                          }
                          className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-[#090d16] disabled:opacity-50 cursor-pointer"
                        >
                          Aceptar
                        </button>
                      )}
                      {relation === 'ACCEPTED' && (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                          <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Amigo</span>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Incoming Friend Requests */}
            {syncData && syncData.incomingRequests.length > 0 && (
              <div className="border-t border-slate-800 pt-4 space-y-2.5">
                <h3 className="text-xs font-semibold text-[#d4af37]">
                  Solicitudes de Amistad Recibidas ({syncData.incomingRequests.length})
                </h3>
                {syncData.incomingRequests.map((req) => (
                  <div
                    key={req.friendship_id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#090d16] p-3"
                  >
                    <div>
                      <p className="text-xs font-semibold text-white">@{req.username}</p>
                      <p className="text-[11px] text-slate-400">{req.rank_title}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={respondingFriendId === req.friendship_id}
                        aria-label={`Rechazar a ${req.username}`}
                        onClick={() =>
                          handleRespondFriend(req.friendship_id, 'REJECT', req.username)
                        }
                        className="rounded border border-slate-700 p-1.5 text-slate-400 hover:text-white disabled:opacity-50 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={respondingFriendId === req.friendship_id}
                        aria-label={`Aceptar a ${req.username}`}
                        onClick={() =>
                          handleRespondFriend(req.friendship_id, 'ACCEPT', req.username)
                        }
                        className="rounded bg-emerald-500 p-1.5 text-[#090d16] hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Outgoing Pending Friend Requests */}
            {syncData && syncData.outgoingRequests.length > 0 && (
              <div className="border-t border-slate-800 pt-4 space-y-2">
                <h3 className="text-xs font-semibold text-slate-300">
                  Solicitudes Enviadas ({syncData.outgoingRequests.length})
                </h3>
                {syncData.outgoingRequests.map((req) => (
                  <div
                    key={req.friendship_id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#090d16] px-3 py-2"
                  >
                    <div>
                      <p className="text-xs font-semibold text-white">@{req.username}</p>
                      <p className="text-[11px] text-slate-400">Esperando respuesta</p>
                    </div>
                    <button
                      type="button"
                      disabled={respondingFriendId === req.friendship_id}
                      onClick={() =>
                        handleRespondFriend(req.friendship_id, 'REJECT', req.username)
                      }
                      className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white disabled:opacity-50 cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Real-Time Friends List */}
            <div className="border-t border-slate-800 pt-4 space-y-3">
              <h3 className="text-xs font-semibold text-slate-300">
                Amigos Conectados y Contactos ({syncData?.friends.length ?? 0})
              </h3>

              {!syncData || syncData.friends.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  Aún no tienes amigos agregados. Busca un @username arriba para conectar.
                </p>
              ) : (
                <div className="divide-y divide-slate-800">
                  {syncData.friends.map((friend) => (
                    <div key={friend.id} className="py-3 first:pt-0 last:pb-0 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            title={friend.online ? 'En línea ahora' : 'Desconectado'}
                            className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                              friend.online ? 'bg-emerald-400' : 'bg-slate-600'
                            }`}
                          />
                          <span className="text-sm font-semibold text-white truncate">
                            @{friend.username}
                          </span>
                          <span className="text-[11px] text-slate-400 whitespace-nowrap">
                            {friend.online ? 'En línea' : 'Ausente'}
                          </span>
                        </div>
                        <span className="font-mono text-xs text-[#d4af37] tabular-nums shrink-0">
                          {friend.points} pts
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-400">{friend.rank_title}</span>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={invitingUserId === friend.id}
                            onClick={() => handleChallengeFriend(friend.id, '1v1')}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-[#d4af37] hover:text-white cursor-pointer whitespace-nowrap"
                          >
                            <Swords className="h-3 w-3 text-[#d4af37]" aria-hidden="true" />
                            <span>Retar Duelo (1v1)</span>
                          </button>
                          <button
                            type="button"
                            disabled={invitingUserId === friend.id}
                            onClick={() => handleChallengeFriend(friend.id, '2v2')}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-[#d4af37] hover:text-white cursor-pointer whitespace-nowrap"
                          >
                            <Users className="h-3 w-3 text-[#d4af37]" aria-hidden="true" />
                            <span>Invitar a Equipo (2v2)</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Leaderboard */}
          <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-judicial text-xl font-bold text-white">
                Cuadro de Honor Nacional
              </h2>
              <Award className="h-5 w-5 text-[#d4af37]" aria-hidden="true" />
            </div>

            {!syncData || syncData.leaderboard.length === 0 ? (
              <p className="text-xs text-slate-500">
                El ranking se completará conforme se registren litigantes.
              </p>
            ) : (
              <div className="divide-y divide-slate-800">
                {syncData.leaderboard.map((entry, idx) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-5 font-mono font-semibold text-slate-400 tabular-nums">
                        {idx + 1}.
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate">
                          @{entry.username}
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {entry.rank_title}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono font-semibold text-[#d4af37] tabular-nums shrink-0">
                      {entry.points} pts
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Complaints & Suggestions Box */}
          <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-judicial text-xl font-bold text-white">
                  Buzón de Quejas y Sugerencias
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Envía tus comentarios directamente al Administrador del Tribunal.
                </p>
              </div>
              <MessageSquareWarning className="h-5 w-5 text-[#d4af37] shrink-0" aria-hidden="true" />
            </div>

            <form onSubmit={handleSubmitFeedback} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFbCategory('SUGERENCIA')}
                  className={`rounded-lg border py-2 text-xs font-bold transition-colors cursor-pointer ${
                    fbCategory === 'SUGERENCIA'
                      ? 'border-[#d4af37] bg-[#d4af37]/15 text-[#d4af37]'
                      : 'border-slate-700 bg-[#090d16] text-slate-300 hover:border-slate-600'
                  }`}
                >
                  Sugerencia
                </button>
                <button
                  type="button"
                  onClick={() => setFbCategory('QUEJA')}
                  className={`rounded-lg border py-2 text-xs font-bold transition-colors cursor-pointer ${
                    fbCategory === 'QUEJA'
                      ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                      : 'border-slate-700 bg-[#090d16] text-slate-300 hover:border-slate-600'
                  }`}
                >
                  Queja
                </button>
              </div>

              <div>
                <label htmlFor="fb-subject" className="block text-xs font-semibold text-slate-300 mb-1">
                  Asunto
                </label>
                <input
                  id="fb-subject"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={fbSubject}
                  onChange={(e) => setFbSubject(e.target.value)}
                  placeholder="Resumen breve..."
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="fb-message" className="block text-xs font-semibold text-slate-300 mb-1">
                  Detalle
                </label>
                <textarea
                  id="fb-message"
                  rows={3}
                  required
                  minLength={6}
                  maxLength={1200}
                  value={fbMessage}
                  onChange={(e) => setFbMessage(e.target.value)}
                  placeholder="Describe tu queja o sugerencia para mejorar el juego..."
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={sendingFeedback}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#d4af37] py-2.5 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{sendingFeedback ? 'Enviando...' : 'Enviar al Administrador'}</span>
              </button>
            </form>

            {myFeedback.length > 0 && (
              <div className="border-t border-slate-800 pt-4 space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Tus envíos recientes ({myFeedback.length})
                </p>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {myFeedback.slice(0, 8).map((fb) => (
                    <div
                      key={fb.id}
                      className="rounded-lg border border-slate-800 bg-[#090d16] p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-bold text-[10px] uppercase tracking-wider ${
                            fb.category === 'QUEJA' ? 'text-amber-300' : 'text-[#d4af37]'
                          }`}
                        >
                          {fb.category}
                        </span>
                        <span
                          className={`text-[10px] font-semibold ${
                            fb.status === 'REVIEWED' ? 'text-emerald-400' : 'text-slate-400'
                          }`}
                        >
                          {fb.status === 'REVIEWED' ? 'Revisado' : 'Pendiente'}
                        </span>
                      </div>
                      <p className="font-semibold text-white">{fb.subject}</p>
                      <p className="text-slate-300 leading-relaxed">{fb.message}</p>
                      {fb.admin_note && (
                        <p className="text-[11px] text-emerald-300 border-t border-slate-800 pt-1.5 mt-1">
                          Respuesta Admin: {fb.admin_note}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      {showNoWhatsappModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="no-wa-group-title"
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4"
        >
          <div className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border border-slate-700 bg-[#0e1525] p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="rounded-lg border border-slate-700 bg-[#090d16] p-2 text-emerald-400">
                  <MessageCircle className="h-5 w-5" aria-hidden="true" />
                </div>
                <h2 id="no-wa-group-title" className="font-judicial text-xl font-bold text-white">
                  Grupo de WhatsApp
                </h2>
              </div>
              <button
                type="button"
                aria-label="Cerrar ventana"
                onClick={() => setShowNoWhatsappModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="text-sm text-slate-300 leading-relaxed">
              Por el momento no contamos con grupo de WhatsApp. Cuando el Administrador publique el enlace oficial de la comunidad, podrás unirte directamente desde este botón.
            </p>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowNoWhatsappModal(false)}
                className="rounded-lg bg-[#d4af37] px-5 py-2 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

