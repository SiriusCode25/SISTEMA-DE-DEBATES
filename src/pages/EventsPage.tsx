import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CheckCircle2,
  Crown,
  Gavel,
  Scale,
  Sparkles,
  Swords,
  Trophy,
  Users,
} from 'lucide-react';
import { EventEnrollModal } from '../components/EventEnrollModal';
import { useAuth } from '../context/AuthContext';
import { subscribeEventDetails, subscribeSpecialEvents } from '../lib/store';
import type { EventBracketMatch, EventRegistration, SpecialEvent } from '../types';

interface EventsPageProps {
  onNavigate: (path: string) => void;
}

export function EventsPage({ onNavigate }: EventsPageProps) {
  const { user, whatsappPhone } = useAuth();
  const [events, setEvents] = useState<SpecialEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [registrations, setRegistrations] = useState<EventRegistration[]>([]);
  const [brackets, setBrackets] = useState<EventBracketMatch[]>([]);
  const [enrollOpen, setEnrollOpen] = useState(false);

  const isAdmin = user?.role === 'ADMIN';

  useEffect(() => {
    setLoadingEvents(true);
    const unsub = subscribeSpecialEvents(Boolean(isAdmin), (list) => {
      setEvents(list);
      setLoadingEvents(false);
    });
    return () => unsub();
  }, [isAdmin]);

  useEffect(() => {
    if (events.length === 0) {
      setSelectedEventId('');
      return;
    }
    if (!selectedEventId || !events.some((e) => e.id === selectedEventId)) {
      setSelectedEventId(events[0].id);
    }
  }, [events, selectedEventId]);

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId]
  );

  useEffect(() => {
    setRegistrations([]);
    setBrackets([]);
    if (!selectedEvent?.id) return;
    const unsub = subscribeEventDetails(selectedEvent.id, (details) => {
      setRegistrations(details.registrations);
      setBrackets(details.brackets);
    });
    return () => unsub();
  }, [selectedEvent?.id]);

  if (!user) return null;

  const myRegistration = registrations.find((r) => r.uid === user.id) ?? null;
  const myReadyBracket =
    brackets.find(
      (b) =>
        b.status === 'READY' &&
        b.match_id &&
        (b.player_a_uid === user.id || b.player_b_uid === user.id)
    ) ?? null;

  const roundsMap = new Map<number, EventBracketMatch[]>();
  for (const b of brackets) {
    const arr = roundsMap.get(b.round) ?? [];
    arr.push(b);
    roundsMap.set(b.round, arr);
  }
  const roundsList = Array.from(roundsMap.entries()).sort((a, b) => a[0] - b[0]);

  const competingRoster = registrations.filter(
    (r) => r.status === 'APPROVED' || r.status === 'ELIMINATED' || r.status === 'CHAMPION'
  );

  return (
    <main className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8 space-y-8">
      {/* Header */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#d4af37]">
            <Trophy className="h-4 w-4" aria-hidden="true" />
            <span>Torneos Supremos por Eliminación Directa · Cruces IA</span>
          </div>
          <h1 className="font-judicial text-3xl sm:text-4xl font-bold text-white">
            Eventos Especiales del Tribunal
          </h1>
          <p className="text-xs text-slate-400 max-w-2xl">
            Compite en casos jurídicos de alto impacto generados por la Inteligencia Artificial. Solicita tu inscripción vía WhatsApp y enfrenta llaves estratégicas hasta coronar al Gran Campeón.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 hover:border-[#d4af37] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Volver al Lobby</span>
          </button>
        </div>
      </section>

      {loadingEvents ? (
        <div className="rounded-xl border border-slate-800 bg-[#0e1525] p-12 text-center">
          <p className="text-sm text-slate-400">Cargando cartelera de eventos especiales...</p>
        </div>
      ) : events.length === 0 ? (
        <section className="rounded-xl border border-dashed border-slate-800 bg-[#0e1525] p-12 text-center space-y-3">
          <Trophy className="mx-auto h-10 w-10 text-slate-600" aria-hidden="true" />
          <h2 className="font-judicial text-2xl font-bold text-white">
            Próximamente Nuevos Torneos Especiales
          </h2>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            El Administrador aún no ha activado un evento especial en este momento. Revisa pronto o participa en Salas Aleatorias mientras tanto.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            className="rounded-lg bg-[#d4af37] px-5 py-2.5 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] cursor-pointer"
          >
            Ir al Lobby Judicial
          </button>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8">
          {/* Event Selector Rail */}
          <aside className="lg:col-span-4 min-w-0 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Torneos Disponibles ({events.length})
            </h2>
            <div className="space-y-3">
              {events.map((evt) => {
                const selected = evt.id === selectedEvent?.id;
                return (
                  <button
                    key={evt.id}
                    type="button"
                    onClick={() => setSelectedEventId(evt.id)}
                    className={`w-full text-left rounded-xl border p-4 transition-colors cursor-pointer space-y-2 ${
                      selected
                        ? 'border-[#d4af37] bg-[#141c31]'
                        : 'border-slate-800 bg-[#0e1525] hover:border-slate-700'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-[#d4af37]">{evt.legal_branch}</span>
                      <span
                        className={`font-semibold ${
                          evt.status === 'CANCELLED'
                            ? 'text-red-400'
                            : evt.status === 'FINISHED'
                            ? 'text-slate-400'
                            : evt.status === 'IN_PROGRESS'
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                        }`}
                      >
                        {evt.status === 'CANCELLED'
                          ? 'Cancelado'
                          : evt.status === 'FINISHED'
                          ? 'Finalizado'
                          : evt.status === 'IN_PROGRESS'
                          ? `Ronda ${evt.current_round} en curso`
                          : 'Inscripciones abiertas'}
                      </span>
                    </div>
                    <h3 className="font-judicial text-lg font-bold text-white leading-snug">
                      {evt.title}
                    </h3>
                    <p className="text-xs text-slate-400 line-clamp-2">{evt.prize_description}</p>
                    {!evt.is_active && isAdmin && (
                      <p className="text-[11px] font-semibold text-amber-400">
                        Oculto para usuarios (borrador Admin)
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Selected Event Details */}
          {selectedEvent && (
            <div className="lg:col-span-8 min-w-0 space-y-6">
              {/* Spotlight Hero Card */}
              <section className="rounded-xl border border-[#d4af37]/40 bg-[#0e1525] p-5 sm:p-8 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#d4af37] font-semibold">
                      <span>{selectedEvent.legal_branch}</span>
                      <span aria-hidden="true">·</span>
                      <span>Caso {selectedEvent.complexity}</span>
                      <span aria-hidden="true">·</span>
                      <span>Eliminación Directa 1v1</span>
                    </div>
                    <h2 className="font-judicial text-2xl sm:text-3xl font-bold text-white break-words">
                      {selectedEvent.title}
                    </h2>
                    <p className="text-sm text-slate-300 leading-relaxed break-words">
                      {selectedEvent.description}
                    </p>
                  </div>

                  {/* Enrollment Status / CTA */}
                  <div className="shrink-0 w-full sm:w-auto">
                    {myRegistration?.status === 'CHAMPION' ? (
                      <div className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-[#d4af37] bg-[#d4af37]/15 px-4 py-2.5 text-xs font-bold text-[#d4af37]">
                        <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>¡Eres el Campeón!</span>
                      </div>
                    ) : myRegistration?.status === 'APPROVED' ? (
                      <div className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-emerald-500/50 bg-emerald-950/40 px-4 py-2.5 text-xs font-bold text-emerald-300">
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Cupo Habilitado</span>
                      </div>
                    ) : selectedEvent.status === 'CANCELLED' ? (
                      <div className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-red-500/50 bg-red-950/40 px-4 py-2.5 text-xs font-bold text-red-300">
                        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Evento cancelado</span>
                      </div>
                    ) : myRegistration?.status === 'ELIMINATED' ? (
                      <div className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-400">
                        <span>Eliminado del cuadro</span>
                      </div>
                    ) : selectedEvent.status === 'REGISTRATION' ? (
                      <button
                        type="button"
                        onClick={() => setEnrollOpen(true)}
                        className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-[#d4af37] px-5 py-2.5 text-center text-xs font-bold text-[#090d16] hover:bg-[#e5c453] cursor-pointer"
                      >
                        <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          {myRegistration?.status === 'PENDING'
                            ? 'Solicitud Enviada · Ver WhatsApp'
                            : 'Inscribirme al Evento'}
                        </span>
                      </button>
                    ) : (
                      <span className="inline-flex w-full sm:w-auto items-center justify-center rounded-lg border border-slate-700 bg-[#090d16] px-4 py-2 text-xs text-slate-400">
                        Cuadro cerrado
                      </span>
                    )}
                  </div>
                </div>

                {/* Grand Winner Prize Banner */}
                <div className="rounded-xl border border-[#d4af37]/50 bg-gradient-to-r from-[#1a160c] via-[#151c2e] to-[#0e1525] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div className="rounded-lg border border-[#d4af37]/40 bg-[#d4af37]/15 p-2.5 text-[#d4af37] shrink-0">
                      <Crown className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#d4af37]">
                        Premio Oficial del Gran Campeón
                      </p>
                      <p className="text-base font-bold text-white mt-0.5">
                        {selectedEvent.prize_description}
                      </p>
                    </div>
                  </div>
                  <div className="text-xs text-slate-300 shrink-0 tabular-nums">
                    <span className="font-mono font-bold text-[#d4af37]">
                      {competingRoster.length}
                    </span>{' '}
                    litigantes en cuadro
                  </div>
                </div>

                {/* Emergency Cancellation Notice */}
                {selectedEvent.status === 'CANCELLED' && (
                  <div className="rounded-xl border border-red-500/50 bg-red-950/35 p-5 flex items-start gap-3.5">
                    <AlertTriangle className="h-6 w-6 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="text-xs font-bold uppercase tracking-wider text-red-300">
                        Evento Cancelado por Emergencia
                      </p>
                      <p className="text-sm text-slate-200 leading-relaxed">
                        {selectedEvent.cancel_reason ||
                          'Este torneo especial fue cancelado por disposición administrativa.'}
                      </p>
                    </div>
                  </div>
                )}

                {/* Champion Banner when Finished */}
                {selectedEvent.status === 'FINISHED' && selectedEvent.champion_username && (
                  <div className="rounded-xl border border-emerald-500/50 bg-emerald-950/30 p-5 flex items-center gap-4">
                    <Award className="h-8 w-8 text-[#d4af37] shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                        Torneo Concluido · Campeón Supremo
                      </p>
                      <p className="font-judicial text-2xl font-bold text-white">
                        @{selectedEvent.champion_username}
                      </p>
                    </div>
                  </div>
                )}

                {/* Ready Match CTA if current user has an active bracket */}
                {selectedEvent.status !== 'CANCELLED' && myReadyBracket && (
                  <div className="rounded-xl border border-emerald-500/60 bg-[#0d1f1d] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                        <Swords className="h-4 w-4" aria-hidden="true" />
                        <span>
                          Tu duelo de {myReadyBracket.round_label} está habilitado · Sala{' '}
                          {myReadyBracket.match_code}
                        </span>
                      </p>
                      <p className="text-sm font-semibold text-white mt-1">
                        @{myReadyBracket.player_a_username} (A Favor) vs @
                        {myReadyBracket.player_b_username} (En Contra)
                      </p>
                      {myReadyBracket.strategy_reason && (
                        <p className="text-xs text-slate-300 mt-1">
                          Criterio IA: {myReadyBracket.strategy_reason}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/match/${myReadyBracket.match_id}`)}
                      className="rounded-lg bg-emerald-500 px-5 py-2.5 text-xs font-bold text-[#090d16] hover:bg-emerald-400 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Entrar a mi Duelo
                    </button>
                  </div>
                )}
              </section>

              {/* High-Stakes AI Case Dossier */}
              <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-[#d4af37]">
                    <Scale className="h-4 w-4" aria-hidden="true" />
                    <h3 className="font-judicial text-xl font-bold text-white">
                      Expediente Supremo del Evento: {selectedEvent.case_data.titulo}
                    </h3>
                  </div>
                </div>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {selectedEvent.case_data.contexto_hechos}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-800 pt-4 text-xs">
                  <div className="rounded-lg border border-emerald-500/20 bg-[#090d16] p-3.5 space-y-1">
                    <p className="font-bold text-emerald-400">Tesis Equipo A (A Favor)</p>
                    <p className="text-slate-300 leading-relaxed">
                      {selectedEvent.case_data.postura_a_favor}
                    </p>
                  </div>
                  <div className="rounded-lg border border-amber-500/20 bg-[#090d16] p-3.5 space-y-1">
                    <p className="font-bold text-amber-400">Tesis Equipo B (En Contra)</p>
                    <p className="text-slate-300 leading-relaxed">
                      {selectedEvent.case_data.postura_en_contra}
                    </p>
                  </div>
                </div>
                {selectedEvent.case_data.leyes_en_conflicto.length > 0 && (
                  <div className="flex flex-wrap gap-2 text-[11px] text-slate-400 pt-1">
                    {selectedEvent.case_data.leyes_en_conflicto.map((law) => (
                      <span
                        key={law}
                        className="rounded border border-slate-800 bg-[#090d16] px-2.5 py-1 break-words max-w-full"
                      >
                        {law}
                      </span>
                    ))}
                  </div>
                )}
              </section>

              {/* Strategic AI Elimination Brackets */}
              <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-judicial text-2xl font-bold text-white">
                      Cuadro Estratégico de Eliminación (IA)
                    </h3>
                    {selectedEvent.ai_strategy_note && (
                      <p className="text-xs text-[#d4af37] mt-1 flex items-start gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{selectedEvent.ai_strategy_note}</span>
                      </p>
                    )}
                  </div>
                </div>

                {roundsList.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-800 py-8 px-4 text-center space-y-2">
                    <Gavel className="mx-auto h-6 w-6 text-slate-600" aria-hidden="true" />
                    <p className="text-xs text-slate-400">
                      La IA generará los enfrentamientos estratégicos en cuanto el administrador cierre las inscripciones e inicie la Ronda 1.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {roundsList.map(([roundNum, items]) => (
                      <div key={roundNum} className="space-y-3">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[#d4af37] border-b border-slate-800 pb-2">
                          {items[0]?.round_label || `Ronda ${roundNum}`}
                        </h4>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {items.map((b) => {
                            const isMine =
                              b.player_a_uid === user.id || b.player_b_uid === user.id;
                            return (
                              <div
                                key={b.id}
                                className={`min-w-0 rounded-xl border p-4 space-y-2.5 ${
                                  isMine
                                    ? 'border-[#d4af37]/60 bg-[#131b30]'
                                    : 'border-slate-800 bg-[#090d16]'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                  <span className="font-mono text-slate-400">
                                    Llave #{b.slot} {b.match_code ? `· ${b.match_code}` : ''}
                                  </span>
                                  <span
                                    className={`font-semibold ${
                                      b.status === 'FINISHED'
                                        ? 'text-emerald-400'
                                        : b.status === 'BYE'
                                        ? 'text-sky-300'
                                        : 'text-amber-300'
                                    }`}
                                  >
                                    {b.status === 'FINISHED'
                                      ? `Ganó @${b.winner_username}`
                                      : b.status === 'BYE'
                                      ? 'Pase Directo'
                                      : 'Listo para Litigar'}
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
                                  <span
                                    className={`min-w-0 truncate ${
                                      b.winner_uid && b.winner_uid === b.player_a_uid
                                        ? 'text-emerald-400'
                                        : 'text-white'
                                    }`}
                                  >
                                    @{b.player_a_username}
                                  </span>
                                  <span className="text-xs text-slate-500 font-mono shrink-0">VS</span>
                                  <span
                                    className={`min-w-0 truncate ${
                                      b.winner_uid && b.winner_uid === b.player_b_uid
                                        ? 'text-emerald-400'
                                        : 'text-white'
                                    }`}
                                  >
                                    {b.player_b_uid ? `@${b.player_b_username}` : 'PASE DIRECTO'}
                                  </span>
                                </div>

                                {b.strategy_reason && (
                                  <p className="text-[11px] text-slate-400 leading-relaxed">
                                    {b.strategy_reason}
                                  </p>
                                )}

                                {b.match_id && (isMine || isAdmin || b.status === 'FINISHED') && (
                                  <div className="pt-1 flex justify-end">
                                    <button
                                      type="button"
                                      onClick={() => onNavigate(`/match/${b.match_id}`)}
                                      className="rounded-lg border border-[#d4af37]/50 px-3 py-1.5 text-[11px] font-semibold text-[#d4af37] hover:bg-[#d4af37] hover:text-[#090d16] transition-colors cursor-pointer"
                                    >
                                      {b.status === 'READY' ? 'Ir a la Sala' : 'Ver Sentencia'}
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Approved Participants Roster */}
              <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-judicial text-xl font-bold text-white">
                    Competidores Habilitados ({competingRoster.length})
                  </h3>
                  <Users className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
                </div>

                {competingRoster.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Aún no hay competidores confirmados en este torneo. ¡Sé el primero en solicitar cupo!
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {competingRoster.map((r) => (
                      <div
                        key={r.uid}
                        className="rounded-lg border border-slate-800 bg-[#090d16] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">@{r.username}</p>
                          <p className="text-[11px] text-slate-400 truncate">{r.rank_title}</p>
                        </div>
                        <span
                          className={`font-semibold shrink-0 ${
                            r.status === 'CHAMPION'
                              ? 'text-[#d4af37]'
                              : r.status === 'ELIMINATED'
                              ? 'text-slate-500'
                              : 'text-emerald-400'
                          }`}
                        >
                          {r.status === 'CHAMPION'
                            ? 'Campeón'
                            : r.status === 'ELIMINATED'
                            ? 'Eliminado'
                            : 'Activo'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      <EventEnrollModal
        isOpen={enrollOpen}
        onClose={() => setEnrollOpen(false)}
        event={selectedEvent}
        user={user}
        whatsappPhone={whatsappPhone}
        registration={myRegistration}
      />
    </main>
  );
}
