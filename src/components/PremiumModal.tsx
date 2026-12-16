import { BookOpen, Crown, ExternalLink, Scale, ShieldAlert, X } from 'lucide-react';
import { buildWhatsAppPremiumUrl } from '../shared/rules';

interface PremiumModalProps {
  isOpen: boolean;
  onClose: () => void;
  username: string;
  whatsappPhone: string;
}

export function PremiumModal({
  isOpen,
  onClose,
  username,
  whatsappPhone,
}: PremiumModalProps) {
  if (!isOpen) return null;

  const whatsappUrl = buildWhatsAppPremiumUrl(whatsappPhone, username);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="premium-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 sm:p-4"
    >
      <div className="w-full max-w-xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-xl border border-[#d4af37]/40 bg-[#0d1321] shadow-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2 text-[#d4af37] min-w-0">
            <Crown className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="text-[11px] sm:text-xs font-bold tracking-wider truncate">
              MEMBRESÍA LITIGANTE PREMIUM
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana Premium"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 sm:p-8 space-y-5 sm:space-y-6">
          <div>
            <h2
              id="premium-modal-title"
              className="font-judicial text-3xl font-bold text-white"
            >
              Domina el Estrado con Inteligencia Jurídica
            </h2>
            <p className="mt-2 text-sm text-slate-300 leading-relaxed">
              Desbloquea las tres habilidades tácticas avanzadas en tiempo real dentro de cada audiencia y lleva tu capacidad argumentativa al nivel de un estudio de élite en Perú.
            </p>
          </div>

          <div className="space-y-4 border-y border-slate-800 py-5">
            <div className="flex items-start gap-3.5">
              <div className="mt-0.5 rounded-lg border border-[#d4af37]/30 bg-[#d4af37]/10 p-2 text-[#d4af37]">
                <BookOpen className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Asistente de Códigos del Perú
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  Recibe en un panel privado los artículos exactos de la Constitución, Código Penal, Código Civil o leyes especiales listos para citar en tu turno.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div className="mt-0.5 rounded-lg border border-[#d4af37]/30 bg-[#d4af37]/10 p-2 text-[#d4af37]">
                <Scale className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Jurisprudencia Vinculante
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  Invoca precedentes reales del Tribunal Constitucional o Plenos de la Corte Suprema para blindar tu teoría del caso.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div className="mt-0.5 rounded-lg border border-[#d4af37]/30 bg-[#d4af37]/10 p-2 text-[#d4af37]">
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Detector de Falacias
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  Analiza al instante el último alegato de la parte contraria para descubrir vacíos probatorios y contradicciones lógicas.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              Seguir con plan gratuito
            </button>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#d4af37] px-5 py-2.5 text-center text-xs font-bold text-[#090d16] hover:bg-[#e5c453] transition-colors break-words"
            >
              <span>Desbloquear por WhatsApp (@{username})</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
