import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Crown,
  Music,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiRequest } from '../lib/api';
import type { AudioStage, GameSettings } from '../shared/rules';
import type { UserProfile } from '../types';

interface AdminUserRow extends UserProfile {
  online: boolean;
}

interface AdminMatchRow {
  id: number;
  code: string;
  mode: string;
  legal_branch: string;
  case_title: string;
  status: string;
  winner_team: string | null;
  created_at: string;
}

interface AdminOverviewResponse {
  settings: GameSettings;
  users: AdminUserRow[];
  matches: AdminMatchRow[];
}

interface AdminPageProps {
  onNavigate: (path: string) => void;
}

export function AdminPage({ onNavigate }: AdminPageProps) {
  const { user } = useAuth();
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [formSettings, setFormSettings] = useState<GameSettings | null>(null);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingStage, setUploadingStage] = useState<AudioStage | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<number | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<number | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiRequest<AdminOverviewResponse>('/api/admin/overview');
      setData(res);
      setFormSettings(res.settings);
      setError('');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'No se pudo cargar el panel administrativo.'
      );
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'ADMIN') {
      void loadOverview();
    }
  }, [loadOverview, user?.role]);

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

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formSettings) return;
    setSavingSettings(true);
    setStatusMsg('');
    setError('');
    try {
      const res = await apiRequest<{ settings: GameSettings }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(formSettings),
      });
      setFormSettings(res.settings);
      setStatusMsg('Parámetros del Tribunal guardados correctamente.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al guardar configuración.');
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
      await apiRequest(`/api/admin/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadOverview();
      setStatusMsg(`Cuenta @${target.username} actualizada.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo actualizar el usuario.');
    }
  };

  const handleDeleteUser = async (target: AdminUserRow) => {
    setError('');
    setStatusMsg('');
    setDeletingUserId(target.id);
    try {
      await apiRequest(`/api/admin/users/${target.id}`, {
        method: 'DELETE',
      });
      setConfirmDeleteUserId(null);
      await loadOverview();
      setStatusMsg(`Cuenta @${target.username} eliminada permanentemente.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo eliminar la cuenta.');
    } finally {
      setDeletingUserId(null);
    }
  };

  const handleUploadStageMusic = async (stage: AudioStage, file: File | null) => {
    if (!file) return;
    setError('');
    setStatusMsg('');
    if (file.size > 15 * 1024 * 1024) {
      setError('El archivo de audio supera el máximo permitido de 15 MB.');
      return;
    }
    setUploadingStage(stage);
    try {
      const buffer = await file.arrayBuffer();
      const res = await fetch(`/api/admin/music/upload?stage=${stage}`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'X-Original-Filename': encodeURIComponent(file.name),
        },
        body: buffer,
      });
      const payload = (await res.json().catch(() => ({}))) as {
        settings?: GameSettings;
        error?: string;
      };
      if (!res.ok || !payload.settings) {
        throw new Error(payload.error || 'No se pudo subir el archivo de audio.');
      }
      setFormSettings(payload.settings);
      setStatusMsg(`Música actualizada: ${file.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al subir música.');
    } finally {
      setUploadingStage(null);
    }
  };

  const handleClearStageMusic = async (stage: AudioStage) => {
    setError('');
    setStatusMsg('');
    setUploadingStage(stage);
    try {
      const res = await apiRequest<{ settings: GameSettings }>(`/api/admin/music/${stage}`, {
        method: 'DELETE',
      });
      setFormSettings(res.settings);
      setStatusMsg('Se restauró la música predeterminada para ese momento.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo restaurar la música.');
    } finally {
      setUploadingStage(null);
    }
  };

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
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Game Settings Form */}
      {formSettings && (
        <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-5">
          <div>
            <h2 className="font-judicial text-2xl font-bold text-white">
              Reglas de Tiempo, Puntuación y Juez IA
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Los cambios aplican de inmediato a las nuevas audiencias y sincronizaciones.
            </p>
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-6">
            <div className="rounded-lg border border-slate-800 bg-[#090d16] px-4 py-3 text-xs text-slate-300">
              <span className="font-semibold text-[#d4af37]">Fase 1 (Narrador en sala):</span>{' '}
              Sin límite de reloj; el tiempo de <strong className="text-white">Alegato Apertura</strong> comienza automáticamente cuando el narrador termina de explicar las reglas y el caso.
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label htmlFor="set-opening" className="block text-xs font-semibold text-slate-300 mb-1">
                  Alegato Apertura (s)
                </label>
                <input
                  id="set-opening"
                  type="number"
                  min={15}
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
                  min={15}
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
                  max={300}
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
                  min={15}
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
                  min={1}
                  max={500}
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
                  min={-200}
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
                  WhatsApp Oficial Premium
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

            {/* Music & Per-Stage Volume Controls */}
            <div className="border-t border-slate-800 pt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-2 font-judicial text-xl font-bold text-white">
                    <Music className="h-4 w-4 text-[#d4af37]" aria-hidden="true" />
                    <span>Música de Fondo y Volúmenes por Momento</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Sube archivos MP3, WAV, OGG, M4A o WEBM (máx. 15 MB) distintos para cada momento y ajusta su volumen automático.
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
                      url: formSettings.music_narration_url,
                      name: formSettings.music_narration_name,
                      volKey: 'music_vol_narration' as const,
                      volValue: formSettings.music_vol_narration,
                    },
                    {
                      stage: 'debate' as const,
                      title: '2. Durante el Debate',
                      desc: 'Se reduce al volumen indicado mientras los equipos exponen y refutan (si no subes otra pista, continúa la pista inicial a menor volumen).',
                      url: formSettings.music_debate_url,
                      name: formSettings.music_debate_name,
                      volKey: 'music_vol_debate' as const,
                      volValue: formSettings.music_vol_debate,
                    },
                    {
                      stage: 'verdict' as const,
                      title: '3. Veredicto y Resultados',
                      desc: 'Vuelve a su volumen normal o cambia a una pista de fallo final al anunciar resultados.',
                      url: formSettings.music_verdict_url,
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

                      {item.url && (
                        <audio controls preload="none" src={item.url} className="w-full h-8" />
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

                        {item.url && (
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

      {/* Users Table */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-4">
        <h2 className="font-judicial text-2xl font-bold text-white">
          Litigantes Registrados ({data?.users.length ?? 0})
        </h2>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-3 pr-4 font-semibold">Usuario</th>
                <th className="py-3 pr-4 font-semibold">Rango</th>
                <th className="py-3 pr-4 font-semibold text-right">Puntos</th>
                <th className="py-3 pr-4 font-semibold">Estado</th>
                <th className="py-3 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {data?.users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-900/40">
                  <td className="py-3 pr-4 font-semibold text-white">
                    @{u.username}{' '}
                    {u.role === 'ADMIN' && (
                      <span className="text-[#d4af37] font-mono ml-1">(ADMIN)</span>
                    )}
                  </td>
                  <td className="py-3 pr-4 text-slate-300">{u.rank_title}</td>
                  <td className="py-3 pr-4 text-right font-mono text-[#d4af37] tabular-nums">
                    {u.points}
                  </td>
                  <td className="py-3 pr-4 text-slate-300">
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
      <section className="rounded-xl border border-slate-800 bg-[#0e1525] p-6 space-y-4">
        <h2 className="font-judicial text-2xl font-bold text-white">
          Registro de Audiencias ({data?.matches.length ?? 0})
        </h2>

        {!data || data.matches.length === 0 ? (
          <p className="text-xs text-slate-500">No existen audiencias registradas aún.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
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
