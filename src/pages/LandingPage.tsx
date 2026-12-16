import { ArrowRight, Gavel, Mic, Scale, Users } from 'lucide-react';
import { LEGAL_BRANCHES, RANK_TIERS } from '../shared/rules';

interface LandingPageProps {
  onNavigate: (path: string) => void;
}

export function LandingPage({ onNavigate }: LandingPageProps) {
  return (
    <main className="min-h-[calc(100vh-65px)] bg-[#090d16]">
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-800/80">
        <div className="mx-auto grid max-w-[1440px] grid-cols-1 lg:grid-cols-12 items-stretch gap-8 px-4 py-12 sm:px-8 lg:py-20">
          <div className="lg:col-span-6 min-w-0 flex flex-col justify-center space-y-6">
            <p className="text-xs font-semibold tracking-wider text-[#d4af37]">
              Simulador Multijugador de Litigación Oral · Perú
            </p>
            <h1
              className="font-judicial text-3xl sm:text-5xl lg:text-6xl font-bold leading-[1.08] text-white"
              style={{ textWrap: 'balance' }}
            >
              Defiende tu postura ante el Tribunal Digital del Perú
            </h1>
            <p className="max-w-xl text-sm sm:text-base leading-relaxed text-slate-300">
              Enfréntate en juicios orales en tiempo real 1v1 o 2v2 sobre casos inéditos de derecho peruano. Dicta por voz en vivo, resiste el reloj implacable y recibe un fallo motivado del Juez Supremo con Inteligencia Artificial.
            </p>

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 sm:gap-4 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('/register')}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-[#d4af37] px-6 py-3 text-sm font-bold text-[#090d16] hover:bg-[#e5c453] transition-colors cursor-pointer"
              >
                <span>Ingresar al Estrado</span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="inline-flex w-full sm:w-auto items-center justify-center rounded-lg border border-slate-700 bg-slate-900/70 px-6 py-3 text-sm font-semibold text-slate-200 hover:border-[#d4af37]/60 hover:text-white transition-colors cursor-pointer"
              >
                Ingresar con Google
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 text-xs text-slate-400">
              <span>5 Fases Procesales</span>
              <span aria-hidden="true">·</span>
              <span>Voz en Vivo es-PE</span>
              <span aria-hidden="true">·</span>
              <span>Expedientes Irrepetibles</span>
              <span aria-hidden="true">·</span>
              <span>Duelos 1v1 y 2v2</span>
            </div>
          </div>

          <div className="lg:col-span-6 min-w-0">
            <div className="relative h-64 sm:h-80 lg:h-full lg:min-h-[380px] overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
              <img
                src="/src/assets/images/hero_courtroom_lima_1797299863245.jpg"
                alt="Sala solemne del Tribunal Digital Jurídico en Perú"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#090d16]/85 via-[#090d16]/25 to-transparent" />
              <div className="absolute bottom-5 left-6 right-6 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-[#d4af37]">
                    Audiencias Síncronas en Tiempo Real
                  </p>
                  <p className="font-judicial text-xl font-semibold text-white">
                    Constitución, Códigos Peruanos y Jurisprudencia Vinculante
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Mechanism: 5 Phases */}
      <section id="mecanica" className="border-b border-slate-800/80 py-16">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-8">
          <div className="max-w-2xl space-y-2 mb-10">
            <h2 className="font-judicial text-3xl sm:text-4xl font-bold text-white">
              Arquitectura Procesal de Cada Audiencia
            </h2>
            <p className="text-sm sm:text-base text-slate-400">
              Cada sala replica la tensión real de una audiencia oral peruana con tiempos sincronizados y corte automático al llegar a cero.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              {
                num: '01',
                title: 'Lectura del Expediente',
                desc: 'El narrador presenta los hechos controvertidos, leyes aplicables y posturas A Favor y En Contra.',
              },
              {
                num: '02',
                title: 'Alegato de Apertura',
                desc: 'Cada equipo expone su teoría del caso inicial dentro de un turno cronometrado.',
              },
              {
                num: '03',
                title: 'Choque y Réplica',
                desc: 'Dos rondas intensivas de refutación directa, objeciones y uso de habilidades tácticas.',
              },
              {
                num: '04',
                title: 'Pregunta Relámpago',
                desc: 'El Juez IA interroga sobre las contradicciones específicas detectadas durante el debate.',
              },
              {
                num: '05',
                title: 'Clausura y Sentencia',
                desc: 'Petitorio final antes del fallo motivado con puntajes, fundamentos y actualización de rango.',
              },
            ].map((item) => (
              <div
                key={item.num}
                className="rounded-xl border border-slate-800 bg-[#0f1626] p-5 flex flex-col justify-between space-y-3"
              >
                <span className="font-mono text-xs font-semibold text-[#d4af37] tabular-nums">
                  {item.num}
                </span>
                <div>
                  <h3 className="text-base font-semibold text-white">{item.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Branches & Ranks */}
      <section id="ramas" className="py-16">
        <div className="mx-auto max-w-[1440px] grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 px-4 sm:px-8">
          <div className="lg:col-span-7 min-w-0 space-y-6">
            <div>
              <h2 className="font-judicial text-3xl font-bold text-white">
                Cinco Ramas Jurídicas y Casos Irrepetibles
              </h2>
              <p className="mt-2 text-sm text-slate-400 leading-relaxed">
                Cada partida consulta los expedientes anteriores para generar un conflicto peruano inédito, complejo y éticamente desafiante.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {LEGAL_BRANCHES.map((branch) => (
                <div
                  key={branch}
                  className="rounded-xl border border-slate-800 bg-[#0f1626] p-4 flex items-center gap-3.5"
                >
                  <Scale className="h-4 w-4 text-[#d4af37] shrink-0" aria-hidden="true" />
                  <span className="text-sm font-medium text-slate-100">{branch}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="rounded-xl border border-slate-800 bg-[#0f1626] p-4 space-y-1.5">
                <Mic className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
                <p className="text-sm font-semibold text-white">Dictado por Voz</p>
                <p className="text-xs text-slate-400">
                  Transcripción nativa en español peruano directo al alegato.
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0f1626] p-4 space-y-1.5">
                <Gavel className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
                <p className="text-sm font-semibold text-white">Habilidades Tácticas</p>
                <p className="text-xs text-slate-400">
                  Prórrogas, objeciones en vivo y asistencia de códigos peruanos.
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0f1626] p-4 space-y-1.5">
                <Users className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
                <p className="text-sm font-semibold text-white">Red de Litigantes</p>
                <p className="text-xs text-slate-400">
                  Agrega amigos, mira quién está conectado y reta duelos al instante.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 min-w-0 rounded-xl border border-slate-800 bg-[#0f1626] p-6 sm:p-8 flex flex-col justify-between space-y-6">
            <div>
              <h3 className="font-judicial text-2xl font-bold text-white">
                Escalafón Judicial
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Todo litigante inicia en 0 puntos. Cada fallo favorable te acerca a la magistratura.
              </p>
            </div>

            <div className="divide-y divide-slate-800">
              {RANK_TIERS.map((tier) => (
                <div
                  key={tier.title}
                  className="flex items-center justify-between gap-3 py-3 text-sm"
                >
                  <span className="font-medium text-slate-100 min-w-0">{tier.title}</span>
                  <span className="font-mono text-xs text-[#d4af37] tabular-nums shrink-0 whitespace-nowrap">
                    {tier.max === Infinity ? `${tier.min}+ pts` : `${tier.min} – ${tier.max} pts`}
                  </span>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => onNavigate('/register')}
              className="w-full rounded-lg bg-[#d4af37] px-5 py-3 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] transition-colors cursor-pointer"
            >
              Registrarme como Litigante
            </button>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-800/80 py-6">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 text-xs text-slate-500 sm:px-8">
          <span>IUS DEBATE PERÚ · Plataforma Académica de Litigación Oral</span>
          <span>Derecho Peruano · Tiempo Real · Evaluación Judicial con IA</span>
        </div>
      </footer>
    </main>
  );
}
