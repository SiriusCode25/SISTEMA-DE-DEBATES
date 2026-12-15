import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Check,
  Crown,
  Gavel,
  Plus,
  Search,
  Swords,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiRequest } from '../lib/api';
import {
  getNextRankInfo,
  LEGAL_BRANCHES,
  type LegalBranch,
  type MatchMode,
} from '../shared/rules';
import type { SocialSyncResponse } from '../types';

interface DashboardPageProps {
  onNavigate: (path: string) => void;
  onOpenPremium: () => void;
}

interface SearchUserItem {
  id: number;
  username: string;
  points: number;
  rank_title: string;
  is_premium: number;
  online: boolean;
  relation: 'NONE' | 'ACCEPTED' | 'PENDING_OUT' | 'PENDING_IN';
  friendshipId: number | null;
}

export function DashboardPage({ onNavigate, onOpenPremium }: DashboardPageProps) {
  const { user, setUser } = useAuth();
  const [syncData, setSyncData] = useState<SocialSyncResponse | null>(null);
  const [loadError, setLoadError] = useState('');
  const [actionMsg, setActionMsg] = useState('');

  // Create match form
  const [mode, setMode] = useState<MatchMode>('1v1');
  const [legalBranch, setLegalBranch] = useState<LegalBranch>('Penal');
  const [isPublic, setIsPublic] = useState(true);
  const [creatingMatch, setCreatingMatch] = useState(false);

  // Join by code
  const [roomCode, setRoomCode] = useState('');
  const [joiningRoom, setJoiningRoom] = useState(false);

  // Search users
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchUserItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [invitingUserId, setInvitingUserId] = useState<number | null>(null);

  const fetchSocialSync = useCallback(async () => {
    try {
      const data = await apiRequest<SocialSyncResponse>('/api/social/sync');
      setSyncData(data);
      setUser(data.user);
      setLoadError('');
    } catch (err) {
      setLoadError(
        err instanceof ApiError ? err.message : 'No se pudo sincronizar el lobby social.'
      );
    }
  }, [setUser]);

  useEffect(() => {
    void fetchSocialSync();
    const timer = window.setInterval(() => {
      void fetchSocialSync();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [fetchSocialSync]);

  const handleCreateMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingMatch(true);
    setActionMsg('');
    try {
      const data = await apiRequest<{ matchId: number }>('/api/matches', {
        method: 'POST',
        body: JSON.stringify({ mode, legalBranch, isPublic }),
      });
      onNavigate(`/match/${data.matchId}`);
    } catch (err) {
      setActionMsg(
        err instanceof ApiError ? err.message : 'Error al crear la sala jurídica.'
      );
    } finally {
      setCreatingMatch(false);
    }
  };

  const handleJoinMatch = async (payload: { matchId?: number; code?: string }) => {
    setJoiningRoom(true);
    setActionMsg('');
    try {
      const data = await apiRequest<{ matchId: number }>('/api/matches/join', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onNavigate(`/match/${data.matchId}`);
    } catch (err) {
      setActionMsg(err instanceof ApiError ? err.message : 'No se pudo ingresar a la sala.');
    } finally {
      setJoiningRoom(false);
    }
  };

  const handleSearchUsers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    try {
      const data = await apiRequest<{ users: SearchUserItem[] }>(
        `/api/users/search?q=${encodeURIComponent(searchQuery)}`
      );
      setSearchResults(data.users);
    } catch (err) {
      setActionMsg(err instanceof ApiError ? err.message : 'Error al buscar litigantes.');
    } finally {
      setSearching(false);
    }
  };

  const handleSendFriendRequest = async (targetUserId: number) => {
    try {
      await apiRequest('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      });
      setSearchResults((prev) =>
        prev.map((u) => (u.id === targetUserId ? { ...u, relation: 'PENDING_OUT' } : u))
      );
      await fetchSocialSync();
    } catch (err) {
      setActionMsg(err instanceof ApiError ? err.message : 'Error al enviar solicitud.');
    }
  };

  const handleRespondFriend = async (friendshipId: number, action: 'ACCEPT' | 'REJECT') => {
    try {
      await apiRequest('/api/friends/respond', {
        method: 'POST',
        body: JSON.stringify({ friendshipId, action }),
      });
      await fetchSocialSync();
    } catch (err) {
      setActionMsg(err instanceof ApiError ? err.message : 'Error al responder solicitud.');
    }
  };

  const handleChallengeFriend = async (friendId: number, challengeMode: MatchMode) => {
    setInvitingUserId(friendId);
    setActionMsg('');
    try {
      const data = await apiRequest<{ matchId: number }>('/api/invites/send', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: friendId,
          mode: challengeMode,
          legalBranch,
        }),
      });
      onNavigate(`/match/${data.matchId}`);
    } catch (err) {
      setActionMsg(err instanceof ApiError ? err.message : 'No se pudo enviar el reto.');
    } finally {
      setInvitingUserId(null);
    }
  };

  const handleRespondInvite = async (inviteId: number, action: 'ACCEPT' | 'DECLINE') => {
    try {
      const data = await apiRequest<{ matchId?: number }>('/api/invites/respond', {
        method: 'POST',
        body: JSON.stringify({ inviteId, action }),
      });
      if (action === 'ACCEPT' && data.matchId) {
        onNavigate(`/match/${data.matchId}`);
      } else {
        await fetchSocialSync();
      }
    } catch (err) {
      setActionMsg(err instanceof ApiError ? err.message : 'Error al responder invitación.');
    }
  };

  const currentUser = syncData?.user ?? user;
  if (!currentUser) return null;

  const rankInfo = getNextRankInfo(currentUser.points);

  return (
    <main className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8 space-y-8">
      {/* Top Profile & Rank Banner */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <img
              src="/src/assets/images/emblem_scales_peru_1797299864301.jpg"
              alt="Emblema de rango judicial"
              referrerPolicy="no-referrer"
              className="h-16 w-16 rounded-xl border border-[#d4af37]/30 object-cover shrink-0"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span className="font-mono font-semibold text-[#d4af37]">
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
              <h1 className="font-judicial text-2xl sm:text-3xl font-bold text-white mt-0.5">
                {currentUser.rank_title}
              </h1>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6 w-full lg:w-auto">
            <div className="w-full sm:min-w-[280px] space-y-1.5">
              <div className="flex items-center justify-between gap-4 text-xs">
                <span className="text-slate-400">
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

            {currentUser.is_premium === 0 && (
              <button
                type="button"
                onClick={onOpenPremium}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#d4af37]/60 bg-[#d4af37]/10 px-4 py-2.5 text-xs font-bold text-[#d4af37] hover:bg-[#d4af37] hover:text-[#090d16] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Crown className="h-4 w-4" aria-hidden="true" />
                <span>Desbloquear Habilidades</span>
              </button>
            )}
          </div>
        </div>
      </section>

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

      {/* Incoming Invites & Active Matches */}
      {syncData && (syncData.incomingInvites.length > 0 || syncData.myActiveMatches.length > 0) && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {syncData.incomingInvites.map((inv) => (
            <div
              key={inv.invite_id}
              className="rounded-xl border border-[#d4af37]/50 bg-[#141b2d] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div>
                <p className="text-xs font-semibold text-[#d4af37]">
                  Invitación a Audiencia · {inv.mode} · {inv.legal_branch}
                </p>
                <p className="text-sm font-semibold text-white mt-0.5">
                  @{inv.sender_username} te invita ({inv.team === 'A' ? 'Equipo A Favor' : 'Duelo En Contra'})
                </p>
                <p className="text-xs text-slate-400 line-clamp-1 mt-0.5">{inv.case_title}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleRespondInvite(inv.invite_id, 'DECLINE')}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
                >
                  Rechazar
                </button>
                <button
                  type="button"
                  onClick={() => handleRespondInvite(inv.invite_id, 'ACCEPT')}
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
              className="rounded-xl border border-emerald-500/40 bg-[#0e1a24] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div>
                <p className="text-xs font-semibold text-emerald-400">
                  Tu Sala Activa · {m.code} · {m.mode} · {m.legal_branch}
                </p>
                <p className="text-sm font-semibold text-white mt-0.5 line-clamp-1">
                  {m.case_title}
                </p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Estado: {m.status === 'WAITING' ? 'En Sala de Espera' : `Audiencia en Fase ${m.current_phase}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(`/match/${m.id}`)}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-[#090d16] hover:bg-emerald-400 cursor-pointer whitespace-nowrap shrink-0"
              >
                Reingresar a Sala
              </button>
            </div>
          ))}
        </section>
      )}

      {/* Main Workspace Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left 7 Columns: Create Room & Open Salas */}
        <div className="lg:col-span-7 space-y-6">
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
                className="flex items-center gap-2"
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
                  className="w-28 rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-xs uppercase text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={joiningRoom || !roomCode.trim()}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:border-[#d4af37] disabled:opacity-50 cursor-pointer whitespace-nowrap"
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
                  Crea una nueva sala arriba o reta directamente a un amigo conectado.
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

          {/* Recent Match History */}
          {syncData && syncData.myRecentMatches.length > 0 && (
            <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-4">
              <h2 className="font-judicial text-xl font-bold text-white">
                Historial Reciente de Audiencias
              </h2>
              <div className="divide-y divide-slate-800">
                {syncData.myRecentMatches.map((rm) => {
                  const won = rm.winner_team === rm.team;
                  const draw = rm.winner_team === 'DRAW';
                  return (
                    <div
                      key={rm.id}
                      className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white truncate">
                          {rm.case_title}
                        </p>
                        <p className="text-xs text-slate-400">
                          {rm.legal_branch} · Equipo {rm.team} ·{' '}
                          {draw ? 'Empate' : won ? 'Victoria' : 'Derrota'}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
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
                          className="text-xs font-semibold text-[#d4af37] hover:underline cursor-pointer"
                        >
                          Ver Fallo
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* Right 5 Columns: Social, Friends & Leaderboard */}
        <div className="lg:col-span-5 space-y-6">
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
                  onChange={(e) => setSearchQuery(e.target.value)}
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

            {searchResults.length > 0 && (
              <div className="divide-y divide-slate-800 border-t border-slate-800 pt-3">
                {searchResults.map((u) => (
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
                    {u.relation === 'NONE' && (
                      <button
                        type="button"
                        onClick={() => handleSendFriendRequest(u.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#d4af37] px-3 py-1.5 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] cursor-pointer whitespace-nowrap"
                      >
                        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Agregar</span>
                      </button>
                    )}
                    {u.relation === 'PENDING_OUT' && (
                      <span className="text-xs text-slate-400">Solicitud enviada</span>
                    )}
                    {u.relation === 'PENDING_IN' && u.friendshipId && (
                      <button
                        type="button"
                        onClick={() => handleRespondFriend(u.friendshipId!, 'ACCEPT')}
                        className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-[#090d16] cursor-pointer"
                      >
                        Aceptar
                      </button>
                    )}
                    {u.relation === 'ACCEPTED' && (
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                        <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Amigo</span>
                      </span>
                    )}
                  </div>
                ))}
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
                        aria-label={`Rechazar a ${req.username}`}
                        onClick={() => handleRespondFriend(req.friendship_id, 'REJECT')}
                        className="rounded border border-slate-700 p-1.5 text-slate-400 hover:text-white cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Aceptar a ${req.username}`}
                        onClick={() => handleRespondFriend(req.friendship_id, 'ACCEPT')}
                        className="rounded bg-emerald-500 p-1.5 text-[#090d16] hover:bg-emerald-400 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    </div>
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
                        <div className="flex items-center gap-2">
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
        </div>
      </div>
    </main>
  );
}
