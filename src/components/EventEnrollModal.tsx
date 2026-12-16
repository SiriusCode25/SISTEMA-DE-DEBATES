import { useState } from 'react';
import { CheckCircle2, ExternalLink, MessageCircle, Trophy, X } from 'lucide-react';
import { requestEventParticipation } from '../lib/store';
import { buildWhatsAppEventUrl } from '../shared/rules';
import type { EventRegistration, SpecialEvent, UserProfile } from '../types';

interface EventEnrollModalProps {
  isOpen: boolean;
  onClose: () => void;
  event: SpecialEvent | null;
  user: UserProfile;
  whatsappPhone: string;
  registration?: EventRegistration | null;
}

export function EventEnrollModal({
  isOpen,
  onClose,
  event,
  user,
  whatsappPhone,
  registration,
}: EventEnrollModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const [sentNotice, setSentNotice] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen || !event) return null;

  const whatsappUrl = buildWhatsAppEventUrl(whatsappPhone, user.username, event.title);

  const handleTrackEnrollment = async () => {
    setError('');
    setSubmitting(true);
    try {
      await requestEventParticipation(user, event.id, event.title);
      setSentNotice(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo registrar tu solicitud en la sala.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-enroll-title"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 sm:p-4"
    >
      <div className="w-full max-w-xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-xl border border-[#d4af37]/50 bg-[#0d1321] shadow-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3.5 sm:px-6 sm:py-4 bg-[#121a2d]">
          <div className="flex items-center gap-2 text-[#d4af37] min-w-0">
            <Trophy className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="text-[11px] sm:text-xs font-bold tracking-wider uppercase truncate">
              Inscripción a Evento Especial
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana de inscripción"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 sm:p-7 space-y-5">
          <div>
            <p className="text-xs font-semibold text-[#d4af37]">
              {event.legal_branch} · Nivel {event.complexity}
            </p>
            <h2
              id="event-enroll-title"
              className="font-judicial text-2xl sm:text-3xl font-bold text-white mt-1"
            >
              {event.title}
            </h2>
            <p className="mt-2 text-xs text-slate-300 leading-relaxed">{event.description}</p>
          </div>

          <div className="rounded-xl border border-[#d4af37]/40 bg-[#151d31] p-4 space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#d4af37]">
              Premio al Ganador Absoluto
            </p>
            <p className="text-sm font-semibold text-white">{event.prize_description}</p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#090d16] p-4 space-y-2 text-xs text-slate-300 leading-relaxed">
            <p className="font-semibold text-white">¿Cómo funciona tu acceso al torneo?</p>
            <ol className="list-decimal list-inside space-y-1 text-slate-400">
              <li>
                Presiona el botón de WhatsApp abajo para registrar tu solicitud con{' '}
                <strong className="text-white">@{user.username}</strong>.
              </li>
              <li>
                Coordina directamente con el administrador al número oficial de habilidades y torneos.
              </li>
              <li>
                En cuanto el administrador habilite tu cupo, recibirás una notificación inmediata y la IA sorteará tus cruces estratégicos por eliminación.
              </li>
            </ol>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-2.5 text-xs text-red-200"
            >
              {error}
            </div>
          )}

          {(sentNotice || registration?.status === 'PENDING') && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-200"
            >
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Tu solicitud para <strong className="text-white">@{user.username}</strong> ya fue enviada al administrador. Si aún no escribiste por WhatsApp, puedes abrir el chat ahora.
              </span>
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              Volver a Eventos
            </button>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => void handleTrackEnrollment()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#d4af37] px-5 py-2.5 text-center text-xs font-bold text-[#090d16] hover:bg-[#e5c453] transition-colors"
            >
              <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {submitting
                  ? 'Registrando...'
                  : 'Enviar Solicitud y Abrir WhatsApp'}
              </span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
