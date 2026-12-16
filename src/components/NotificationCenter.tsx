import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Bell,
  CheckCheck,
  Crown,
  Gavel,
  Megaphone,
  MessageSquareWarning,
  Sparkles,
  Swords,
  Trophy,
  UserCheck,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  markAllNotificationsRead,
  markNotificationRead,
  subscribeNotifications,
} from '../lib/store';
import type { NotificationKind } from '../shared/rules';
import type { AppNotification } from '../types';

interface NotificationCenterProps {
  onNavigate: (path: string) => void;
}

function playJudicialChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [587.33, 880]; // D5 -> A5 crisp judicial bell interval
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.09, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.45);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 900);
  } catch {
    // Browser autoplay policies may block chime until user interacts; safe to ignore
  }
}

function getKindMeta(kind: NotificationKind): {
  label: string;
  accent: string;
  icon: React.ComponentType<{ className?: string }>;
} {
  switch (kind) {
    case 'FRIEND_REQUEST':
      return { label: 'Amistad', accent: 'text-sky-400', icon: UserPlus };
    case 'FRIEND_ACCEPTED':
      return { label: 'Conexión', accent: 'text-emerald-400', icon: UserCheck };
    case 'MATCH_INVITE':
      return { label: 'Reto Directo', accent: 'text-[#d4af37]', icon: Swords };
    case 'RANDOM_MATCH_FOUND':
      return { label: 'Sala Aleatoria', accent: 'text-emerald-400', icon: Sparkles };
    case 'ADMIN_SCORE_UPDATE':
      return { label: 'Puntaje', accent: 'text-[#d4af37]', icon: Award };
    case 'ADMIN_PREMIUM_UPDATE':
      return { label: 'Premium', accent: 'text-[#d4af37]', icon: Crown };
    case 'EVENT_NEW_ENROLLMENT':
      return { label: 'Inscripción', accent: 'text-amber-300', icon: Gavel };
    case 'EVENT_APPROVED':
      return { label: 'Acceso Evento', accent: 'text-emerald-400', icon: Trophy };
    case 'EVENT_MATCH_READY':
      return { label: 'Duelo Evento', accent: 'text-[#d4af37]', icon: Swords };
    case 'EVENT_CHAMPION':
      return { label: 'Campeón', accent: 'text-[#d4af37]', icon: Trophy };
    case 'NEW_USER_REGISTERED':
      return { label: 'Nuevo Litigante', accent: 'text-sky-300', icon: UserCheck };
    case 'ADMIN_ANNOUNCEMENT':
      return { label: 'Comunicado Oficial', accent: 'text-[#d4af37]', icon: Megaphone };
    case 'MATCH_CANCELLED':
      return { label: 'Sala Cancelada', accent: 'text-red-400', icon: XCircle };
    case 'EVENT_CANCELLED':
      return { label: 'Evento Cancelado', accent: 'text-red-400', icon: XCircle };
    case 'FEEDBACK_SUBMITTED':
      return { label: 'Queja / Sugerencia', accent: 'text-amber-300', icon: MessageSquareWarning };
    case 'FEEDBACK_REVIEWED':
      return { label: 'Respuesta Admin', accent: 'text-emerald-400', icon: CheckCheck };
    default:
      return { label: 'Aviso', accent: 'text-[#d4af37]', icon: Bell };
  }
}

export function NotificationCenter({ onNavigate }: NotificationCenterProps) {
  const { user } = useAuth();
  const [userNotifs, setUserNotifs] = useState<AppNotification[]>([]);
  const [adminNotifs, setAdminNotifs] = useState<AppNotification[]>([]);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<AppNotification | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const initializedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    initializedRef.current = false;
    seenIdsRef.current = new Set();
    setUserNotifs([]);
    setAdminNotifs([]);
    setToast(null);
    if (!user?.id) return;

    const unsubUser = subscribeNotifications(user.id, (items) => {
      setUserNotifs(items);
    });

    let unsubAdmin: (() => void) | null = null;
    if (user.role === 'ADMIN') {
      unsubAdmin = subscribeNotifications('ADMIN', (items) => {
        setAdminNotifs(items);
      });
    }

    return () => {
      unsubUser();
      if (unsubAdmin) unsubAdmin();
    };
  }, [user?.id, user?.role]);

  const notifications = useMemo(() => {
    const merged = new Map<string, AppNotification>();
    for (const n of userNotifs) merged.set(n.id, n);
    for (const n of adminNotifs) merged.set(n.id, n);
    return Array.from(merged.values())
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 35);
  }, [adminNotifs, userNotifs]);

  // Detect brand-new unread notifications after initial snapshot and raise toast + chime
  useEffect(() => {
    if (!user?.id || notifications.length === 0) return;

    if (!initializedRef.current) {
      notifications.forEach((n) => seenIdsRef.current.add(n.id));
      initializedRef.current = true;
      return;
    }

    const freshUnread = notifications.filter(
      (n) => !n.read && !seenIdsRef.current.has(n.id)
    );
    notifications.forEach((n) => seenIdsRef.current.add(n.id));

    if (freshUnread.length > 0) {
      setToast(freshUnread[0]);
      playJudicialChime();
    }
  }, [notifications, user?.id]);

  // Auto-hide toast after 9 seconds
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 9000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return null;

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleOpenNotification = (notif: AppNotification) => {
    if (!notif.read) {
      void markNotificationRead(notif.id);
    }
    setOpen(false);
    setToast(null);
    if (notif.link && notif.link !== '/') {
      onNavigate(notif.link);
    }
  };

  return (
    <>
      <div ref={containerRef} className="relative">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-label={`Notificaciones (${unreadCount} sin leer)`}
          aria-expanded={open}
          className="relative inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-200 hover:border-[#d4af37] hover:text-white transition-colors cursor-pointer"
        >
          <Bell className={`h-4 w-4 ${unreadCount > 0 ? 'text-[#d4af37]' : ''}`} aria-hidden="true" />
          {unreadCount > 0 && (
            <span className="ml-1.5 rounded bg-[#d4af37] px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-[#090d16] tabular-nums">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>

        {open && (
          <div
            role="region"
            aria-label="Centro de citaciones y notificaciones"
            className="fixed inset-x-3 top-14 sm:inset-x-auto sm:top-auto sm:absolute sm:right-0 sm:mt-2 sm:w-96 max-h-[calc(100dvh-5rem)] flex flex-col rounded-xl border border-[#d4af37]/40 bg-[#0d1424] shadow-2xl z-50 overflow-hidden"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3 bg-[#121a2d] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Gavel className="h-4 w-4 text-[#d4af37] shrink-0" aria-hidden="true" />
                <span className="text-xs font-bold text-white truncate">
                  Notificaciones del Tribunal
                </span>
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllNotificationsRead(notifications)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#d4af37] hover:underline cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Marcar todas</span>
                </button>
              )}
            </div>

            <div className="flex-1 max-h-96 overflow-y-auto divide-y divide-slate-800/80">
              {notifications.length === 0 ? (
                <div className="py-8 px-4 text-center space-y-1">
                  <Bell className="mx-auto h-5 w-5 text-slate-600" aria-hidden="true" />
                  <p className="text-xs text-slate-400">No tienes notificaciones nuevas por ahora.</p>
                </div>
              ) : (
                notifications.map((n) => {
                  const meta = getKindMeta(n.kind);
                  const Icon = meta.icon;
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => handleOpenNotification(n)}
                      className={`w-full text-left px-4 py-3 hover:bg-slate-900/70 transition-colors cursor-pointer flex items-start gap-3 ${
                        !n.read ? 'bg-[#131d33]' : ''
                      }`}
                    >
                      <div className="mt-0.5 rounded-lg border border-slate-700 bg-[#090d16] p-1.5 shrink-0">
                        <Icon className={`h-3.5 w-3.5 ${meta.accent}`} />
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[10px] font-bold uppercase tracking-wider ${meta.accent}`}>
                            {meta.label}
                          </span>
                          {!n.read && (
                            <span
                              aria-label="Sin leer"
                              className="h-2 w-2 rounded-full bg-[#d4af37] shrink-0"
                            />
                          )}
                        </div>
                        <p className="text-xs font-semibold text-white leading-snug">{n.title}</p>
                        <p className="text-[11px] text-slate-300 leading-relaxed line-clamp-2">
                          {n.body}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Creative Floating Judicial Citation Toast */}
      {toast && (
        <aside
          role="status"
          aria-live="polite"
          className="fixed bottom-3 inset-x-3 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-96 z-50 rounded-xl border border-[#d4af37]/70 bg-[#0d1424]/95 p-4 shadow-2xl backdrop-blur"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-[#d4af37]">
              <Gavel className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-bold uppercase tracking-wider">
                Citación Judicial Inmediata
              </span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Cerrar notificación"
              className="rounded p-1 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1.5 text-sm font-bold text-white">{toast.title}</p>
          <p className="mt-1 text-xs text-slate-300 leading-relaxed">{toast.body}</p>
          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                if (!toast.read) void markNotificationRead(toast.id);
                setToast(null);
              }}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer"
            >
              Entendido
            </button>
            {toast.link && toast.link !== '/' && (
              <button
                type="button"
                onClick={() => handleOpenNotification(toast)}
                className="rounded-lg bg-[#d4af37] px-3.5 py-1.5 text-[11px] font-bold text-[#090d16] hover:bg-[#e5c453] cursor-pointer"
              >
                Abrir ahora
              </button>
            )}
          </div>
        </aside>
      )}
    </>
  );
}
