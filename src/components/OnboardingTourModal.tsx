import { useState } from 'react';
import { Award, Clock, Gavel, Mic, Users, X } from 'lucide-react';

interface OnboardingTourModalProps {
  isOpen: boolean;
  onComplete: () => Promise<void> | void;
  onClose?: () => void;
  isFirstTime?: boolean;
}

const TOUR_STEPS = [
  {
    title: '01. Mecánica de Audiencia',
    subtitle: 'Cinco fases procesales con reloj estricto',
    icon: Clock,
    description:
      'Cada juicio oral se desarrolla bajo un cronómetro sincronizado en cinco etapas: Lectura del Expediente, Alegato de Apertura, Choque de Argumentos en dos rondas, Pregunta Relámpago del Juez IA y Alegato de Clausura.',
    highlights: [
      'Cada intervención cuenta con un tiempo límite definido por el Tribunal.',
      'En los últimos 10 segundos el reloj parpadea en rojo carmesí.',
      'Puedes usar hasta 2 habilidades tácticas por audiencia (como Prórroga +20s u Objeción Relámpago).',
    ],
  },
  {
    title: '02. Roles del Tribunal',
    subtitle: 'Litigación individual (1v1) o en dupla (2v2)',
    icon: Gavel,
    description:
      'El Equipo A asume la postura A FAVOR (Fiscalía o Parte Demandante) y el Equipo B defiende la postura EN CONTRA (Defensa o Demandado). En salas 2v2 compartes estrado con un co-litigante.',
    highlights: [
      'El Juez Supremo IA genera expedientes peruanos inéditos que nunca se repiten.',
      'Durante la Fase 4 el Juez formula una Pregunta Relámpago basada en lo alegado en sala.',
      'Al cierre, el Juez emite un veredicto motivado evaluando normas, lógica y refutación.',
    ],
  },
  {
    title: '03. Voz en Vivo y Corte Automático',
    subtitle: 'Oratoria jurídica directa y regla sin piedad',
    icon: Mic,
    description:
      'Activa el micrófono integrado en español de Perú (es-PE) para dictar tu alegato en tiempo real dentro del cuadro de texto, o escribe directamente desde el teclado.',
    highlights: [
      'Al iniciar la sala, el narrador por voz anuncia el caso y las posturas asignadas.',
      'Si el reloj llega a 00:00, el micrófono se apaga automáticamente.',
      'Tu borrador escrito o dictado hasta ese instante se envía de inmediato marcado como [Corte por tiempo agotado].',
    ],
  },
  {
    title: '04. Vida Social y Rangos',
    subtitle: 'Comunidad jurídica y escalafón académico',
    icon: Users,
    description:
      'Agrega compañeros por su @username, verifica quién está en línea en tiempo real y rétalos a duelos 1v1 o invítalos a formar equipo en salas 2v2.',
    highlights: [
      'Todos inician con 0 puntos como Estudiante de 1er Ciclo.',
      'Suma puntos por victoria y asciende a Practicante Preprofesional, Secigrista, Abogado Litigante y Magistrado Supremo.',
      'Desbloquea habilidades jurídicas avanzadas en la modalidad Premium cuando lo necesites.',
    ],
  },
] as const;

export function OnboardingTourModal({
  isOpen,
  onComplete,
  onClose,
  isFirstTime = false,
}: OnboardingTourModalProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const step = TOUR_STEPS[stepIdx];
  const Icon = step.icon;
  const isLast = stepIdx === TOUR_STEPS.length - 1;

  const handleFinish = async () => {
    setSaving(true);
    try {
      await onComplete();
      setStepIdx(0);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 p-3 sm:p-4"
    >
      <div className="w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-xl border border-slate-700/80 bg-[#0e1422] shadow-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Award className="h-5 w-5 text-[#d4af37] shrink-0" aria-hidden="true" />
            <span className="text-[11px] sm:text-xs font-semibold tracking-wider text-[#d4af37] truncate">
              GUÍA DEL TRIBUNAL · PASO {stepIdx + 1} DE {TOUR_STEPS.length}
            </span>
          </div>
          {!isFirstTime && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar guía del juego"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="p-5 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-start gap-4 sm:gap-5">
            <div className="flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-xl border border-[#d4af37]/30 bg-[#d4af37]/10 text-[#d4af37]">
              <Icon className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-3">
              <div>
                <h2
                  id="onboarding-title"
                  className="font-judicial text-2xl sm:text-3xl font-bold text-white"
                >
                  {step.title}
                </h2>
                <p className="text-sm font-medium text-[#d4af37] mt-0.5">{step.subtitle}</p>
              </div>
              <p className="text-sm sm:text-base leading-relaxed text-slate-300">
                {step.description}
              </p>
              <ul className="space-y-2 pt-2">
                {step.highlights.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2.5 text-sm text-slate-300"
                  >
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#d4af37]" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-6 sm:mt-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-slate-800 pt-5">
            <div className="flex items-center justify-center sm:justify-start gap-2">
              {TOUR_STEPS.map((s, idx) => (
                <button
                  key={s.title}
                  type="button"
                  aria-label={`Ir al paso ${idx + 1}`}
                  onClick={() => setStepIdx(idx)}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    idx === stepIdx ? 'w-8 bg-[#d4af37]' : 'w-2 bg-slate-700 hover:bg-slate-600'
                  }`}
                />
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5">
              {stepIdx > 0 && (
                <button
                  type="button"
                  onClick={() => setStepIdx((i) => i - 1)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:border-slate-500 hover:text-white transition-colors cursor-pointer"
                >
                  Anterior
                </button>
              )}
              {!isLast ? (
                <button
                  type="button"
                  onClick={() => setStepIdx((i) => i + 1)}
                  className="flex-1 sm:flex-initial rounded-lg bg-[#d4af37] px-5 py-2 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] transition-colors cursor-pointer"
                >
                  Siguiente
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleFinish}
                  className="flex-1 sm:flex-initial rounded-lg bg-[#d4af37] px-5 py-2 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-60 transition-colors cursor-pointer text-center"
                >
                  {saving ? 'Guardando...' : 'Entendido, entrar al Tribunal'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
