import React, { useState } from 'react';
import { Lock, MessageCircle, Scale, ShieldAlert, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiRequest } from '../lib/api';
import { buildWhatsAppUnbanUrl, normalizeUsername } from '../shared/rules';
import type { UserProfile } from '../types';

interface AuthPageProps {
  mode: 'login' | 'register';
  onNavigate: (path: string) => void;
}

export function AuthPage({ mode, onNavigate }: AuthPageProps) {
  const {
    setUser,
    whatsappPhone,
    bannedAppeal: ctxBannedAppeal,
    clearBannedAppeal,
  } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [bannedAppeal, setBannedAppeal] = useState<{
    username: string;
    whatsappPhone: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isRegister = mode === 'register';
  const activeAppeal = bannedAppeal ?? ctxBannedAppeal;
  const activeError = error || (!isRegister && ctxBannedAppeal ? ctxBannedAppeal.message : '');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBannedAppeal(null);
    clearBannedAppeal();

    const cleanUser = normalizeUsername(username);
    if (!cleanUser) {
      setError('Ingresa un nombre de usuario válido.');
      return;
    }
    if (password.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (isRegister && password !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isRegister ? '/api/auth/register' : '/api/auth/login';
      const data = await apiRequest<{ user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ username: cleanUser, password }),
      });
      setUser(data.user);
      onNavigate('/dashboard');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACCOUNT_BANNED') {
        const appealPhone =
          typeof err.data?.whatsapp_phone === 'string' && err.data.whatsapp_phone.trim()
            ? err.data.whatsapp_phone
            : whatsappPhone;
        const appealUser =
          typeof err.data?.username === 'string' && err.data.username.trim()
            ? err.data.username
            : cleanUser;
        setBannedAppeal({ username: appealUser, whatsappPhone: appealPhone });
        setError(err.message);
      } else {
        setError(
          err instanceof ApiError ? err.message : 'Ocurrió un error al procesar tu solicitud.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-[calc(100vh-65px)] items-center justify-center bg-[#090d16] px-4 py-12">
      <div className="grid w-full max-w-4xl grid-cols-1 overflow-hidden rounded-xl border border-slate-800 bg-[#0e1524] md:grid-cols-12">
        <div className="relative hidden md:block md:col-span-5 bg-slate-900">
          <img
            src="/src/assets/images/emblem_scales_peru_1797299864301.jpg"
            alt="Balanza judicial dorada de IUS DEBATE PERÚ"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#090d16]/90 via-[#090d16]/35 to-transparent" />
          <div className="absolute bottom-6 left-6 right-6 space-y-2">
            <p className="text-xs font-semibold text-[#d4af37]">Tribunal Digital del Perú</p>
            <p className="font-judicial text-2xl font-bold text-white leading-snug">
              {isRegister
                ? 'Inicia tu carrera como Estudiante de 1er Ciclo'
                : 'Regresa al estrado y defiende tu causa'}
            </p>
          </div>
        </div>

        <div className="p-6 sm:p-10 md:col-span-7">
          <div className="mb-6 space-y-1.5">
            <div className="flex items-center gap-2 text-[#d4af37]">
              <Scale className="h-4 w-4" aria-hidden="true" />
              <span className="text-xs font-semibold">
                {isRegister ? 'Registro de Litigante' : 'Acceso al Tribunal'}
              </span>
            </div>
            <h1 className="font-judicial text-3xl font-bold text-white">
              {isRegister ? 'Crea tu credencial jurídica' : 'Inicia sesión en sala'}
            </h1>
            <p className="text-xs text-slate-400">
              {isRegister
                ? 'Elige un @username único para ser encontrado por otros estudiantes de derecho.'
                : 'Ingresa con tu @username y contraseña registrada.'}
            </p>
          </div>

          {activeError && (
            <div
              role="alert"
              className="mb-5 rounded-lg border border-red-500/50 bg-red-950/50 px-4 py-3 text-xs font-medium text-red-200 space-y-3"
            >
              <div className="flex items-start gap-2">
                {activeAppeal && (
                  <ShieldAlert className="h-4 w-4 text-red-300 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <p>{activeError}</p>
              </div>
              {activeAppeal && (
                <div className="border-t border-red-500/30 pt-2.5 flex flex-col gap-2">
                  <p className="text-[11px] text-red-100/90">
                    Si deseas solicitar que levanten la suspensión de tu cuenta{' '}
                    {activeAppeal.username ? `@${activeAppeal.username}` : 'suspendida'}, comunícate directamente con el administrador por WhatsApp:
                  </p>
                  <a
                    href={buildWhatsAppUnbanUrl(
                      activeAppeal.whatsappPhone,
                      activeAppeal.username || 'mi_cuenta'
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-[#090d16] hover:bg-emerald-400 transition-colors"
                  >
                    <MessageCircle className="h-4 w-4" aria-hidden="true" />
                    <span>Contactar por WhatsApp para reactivar cuenta</span>
                  </a>
                </div>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="auth-username"
                className="block text-xs font-semibold text-slate-300 mb-1.5"
              >
                Nombre de usuario (@username)
              </label>
              <div className="relative">
                <User
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                  aria-hidden="true"
                />
                <input
                  id="auth-username"
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ej. abogado_lima"
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-semibold text-slate-300 mb-1.5"
              >
                Contraseña
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                  aria-hidden="true"
                />
                <input
                  id="auth-password"
                  type="password"
                  required
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
                />
              </div>
            </div>

            {isRegister && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  Confirmar contraseña
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-confirm-password"
                    type="password"
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repite tu contraseña"
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 w-full rounded-lg bg-[#d4af37] py-2.5 text-sm font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting
                ? 'Verificando...'
                : isRegister
                ? 'Crear Cuenta y Entrar'
                : 'Iniciar Sesión'}
            </button>
          </form>

          <div className="mt-6 border-t border-slate-800 pt-5 text-center text-xs text-slate-400">
            {isRegister ? (
              <span>
                ¿Ya tienes cuenta?{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  className="font-semibold text-[#d4af37] hover:underline cursor-pointer"
                >
                  Inicia sesión aquí
                </button>
              </span>
            ) : (
              <span>
                ¿Primera vez en el tribunal?{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/register')}
                  className="font-semibold text-[#d4af37] hover:underline cursor-pointer"
                >
                  Regístrate gratis
                </button>
              </span>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
