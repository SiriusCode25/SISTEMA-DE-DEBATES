import React, { useEffect, useState } from 'react';
import {
  LogOut,
  MessageCircle,
  Phone,
  Scale,
  ShieldAlert,
  User,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { suggestUsernameFromFirebaseUser } from '../lib/store';
import {
  buildWhatsAppUnbanUrl,
  validateFullName,
  validatePhoneNumber,
  validateUsername,
} from '../shared/rules';

interface AuthPageProps {
  mode: 'login' | 'register';
  onNavigate: (path: string) => void;
}

export function AuthPage({ mode, onNavigate }: AuthPageProps) {
  const {
    fbUser,
    needsUsername,
    bannedAppeal,
    clearBannedAppeal,
    signInWithGoogle,
    completeUsernameSetup,
    logout,
  } = useAuth();

  // Google onboarding fields (full name + username + phone number)
  const [claimFullName, setClaimFullName] = useState('');
  const [desiredUsername, setDesiredUsername] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isRegister = mode === 'register';

  useEffect(() => {
    setError('');
  }, [mode]);

  useEffect(() => {
    if (fbUser && needsUsername) {
      if (!desiredUsername) {
        setDesiredUsername(suggestUsernameFromFirebaseUser(fbUser));
      }
      if (!claimFullName && fbUser.displayName) {
        setClaimFullName(fbUser.displayName);
      }
    }
  }, [claimFullName, desiredUsername, fbUser, needsUsername]);

  const handleGoogleAuth = async () => {
    setError('');
    clearBannedAppeal();
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Inicio de sesión cancelado. Intenta nuevamente cuando estés listo.');
      } else if (code === 'auth/popup-blocked') {
        setError('Tu navegador bloqueó la ventana emergente de Google. Permite ventanas emergentes e inténtalo de nuevo.');
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo iniciar sesión con Google en este momento.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaimUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const nameCheck = validateFullName(claimFullName);
    if (!nameCheck.valid) {
      setError(nameCheck.error || 'Ingresa tus nombres y apellidos.');
      return;
    }
    const check = validateUsername(desiredUsername);
    if (!check.valid) {
      setError(check.error || 'Ingresa un nombre de usuario válido.');
      return;
    }
    const phoneCheck = validatePhoneNumber(phoneNumber);
    if (!phoneCheck.valid) {
      setError(phoneCheck.error || 'Ingresa un número de celular válido.');
      return;
    }

    setSubmitting(true);
    try {
      await completeUsernameSetup(
        check.normalized,
        nameCheck.normalized,
        phoneCheck.normalized
      );
      onNavigate('/dashboard');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo completar tu registro.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const activeError = error || (bannedAppeal ? bannedAppeal.message : '');

  return (
    <main className="flex min-h-[calc(100vh-65px)] items-center justify-center bg-[#090d16] px-4 py-8 sm:py-10">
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
              {needsUsername
                ? 'Completa tu ficha de litigante'
                : isRegister
                ? 'Regístrate en segundos con tu cuenta de Google'
                : 'Ingresa directo con tu cuenta de Google'}
            </p>
          </div>
        </div>

        <div className="min-w-0 p-5 sm:p-10 md:col-span-7 flex flex-col justify-center">
          <div className="mb-5 space-y-1.5">
            <div className="flex items-center gap-2 text-[#d4af37]">
              <Scale className="h-4 w-4" aria-hidden="true" />
              <span className="text-xs font-semibold">
                {needsUsername
                  ? 'Paso Final de Registro'
                  : isRegister
                  ? 'Registro de Litigante'
                  : 'Acceso al Tribunal'}
              </span>
            </div>
            <h1 className="font-judicial text-3xl font-bold text-white">
              {needsUsername
                ? 'Completa tu ficha jurídica'
                : isRegister
                ? 'Crea tu cuenta con Google'
                : 'Inicia sesión en sala'}
            </h1>
            <p className="text-xs text-slate-400">
              {needsUsername
                ? 'Tu correo proviene de Google. Confirma tus nombres completos, elige tu nombre de usuario y registra tu número de celular.'
                : isRegister
                ? 'Conecta tu cuenta de Google para validar tu correo y luego define tu @usuario y número de celular.'
                : 'El ingreso al tribunal se realiza únicamente mediante tu Cuenta de Google verificada.'}
            </p>
          </div>

          {activeError && (
            <div
              role="alert"
              className="mb-5 rounded-lg border border-red-500/50 bg-red-950/50 px-4 py-3 text-xs font-medium text-red-200 space-y-3 break-words"
            >
              <div className="flex items-start gap-2">
                {bannedAppeal && (
                  <ShieldAlert className="h-4 w-4 text-red-300 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <p className="min-w-0">{activeError}</p>
              </div>
              {bannedAppeal && (
                <div className="border-t border-red-500/30 pt-2.5 flex flex-col gap-2">
                  <p className="text-[11px] text-red-100/90">
                    Si deseas solicitar que levanten la suspensión de tu cuenta{' '}
                    {bannedAppeal.username ? `@${bannedAppeal.username}` : 'suspendida'}, comunícate directamente con el administrador por WhatsApp:
                  </p>
                  <a
                    href={buildWhatsAppUnbanUrl(
                      bannedAppeal.whatsappPhone,
                      bannedAppeal.username || 'mi_cuenta'
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-center text-xs font-bold text-[#090d16] hover:bg-emerald-400 transition-colors"
                  >
                    <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Contactar por WhatsApp para reactivar cuenta</span>
                  </a>
                </div>
              )}
            </div>
          )}

          {fbUser && needsUsername ? (
            <form onSubmit={handleClaimUsername} className="space-y-4">
              <div className="rounded-lg border border-slate-800 bg-[#090d16] px-3.5 py-2.5 text-xs text-slate-300 flex items-center justify-between gap-2">
                <span className="truncate">
                  Correo Google verificado: <strong className="text-white">{fbUser.email}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white shrink-0 cursor-pointer"
                >
                  <LogOut className="h-3 w-3" aria-hidden="true" />
                  <span>Cambiar</span>
                </button>
              </div>

              <div>
                <label
                  htmlFor="claim-fullname"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  Nombres y apellidos completos
                </label>
                <div className="relative">
                  <UserCheck
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                    aria-hidden="true"
                  />
                  <input
                    id="claim-fullname"
                    type="text"
                    required
                    value={claimFullName}
                    onChange={(e) => setClaimFullName(e.target.value)}
                    placeholder="ej. María Fernanda Quispe"
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="claim-username"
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
                    id="claim-username"
                    type="text"
                    required
                    value={desiredUsername}
                    onChange={(e) => setDesiredUsername(e.target.value)}
                    placeholder="ej. abogado_lima"
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  De 3 a 24 caracteres: letras minúsculas, números o guion bajo (_).
                </p>
              </div>

              <div>
                <label
                  htmlFor="claim-phone"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  Número de celular (WhatsApp)
                </label>
                <div className="relative">
                  <Phone
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                    aria-hidden="true"
                  />
                  <input
                    id="claim-phone"
                    type="tel"
                    required
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="ej. +51 986 460 981"
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-[#d4af37] focus:outline-none"
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Solo es visible para ti y para el Administrador del Tribunal para coordinar torneos y soporte.
                </p>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-[#d4af37] py-2.5 text-sm font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {submitting ? 'Registrando cuenta...' : 'Confirmar Ficha y Entrar al Tribunal'}
              </button>
            </form>
          ) : (
            <div className="space-y-5">
              <div className="rounded-xl border border-slate-800 bg-[#090d16] p-4 space-y-2 text-xs text-slate-300 leading-relaxed">
                <p className="font-semibold text-[#d4af37]">
                  {isRegister ? 'Registro Verificado con Google:' : 'Acceso Seguro con Google:'}
                </p>
                {isRegister ? (
                  <ol className="list-decimal list-inside space-y-1 text-slate-400">
                    <li>
                      Conecta tu <strong className="text-white">Cuenta de Google</strong> para validar tu identidad y correo electrónico.
                    </li>
                    <li>
                      Confirma tus <strong className="text-white">nombres completos, @usuario y número de celular</strong> para ingresar al estrado.
                    </li>
                  </ol>
                ) : (
                  <p className="text-slate-400">
                    Haz clic en el botón inferior para ingresar con tu cuenta de Google. Si es tu primera vez, te pediremos elegir tu nombre de usuario y número de celular.
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleAuth}
                className="w-full flex items-center justify-center gap-2.5 rounded-lg bg-[#d4af37] px-5 py-3 text-sm font-bold text-[#090d16] hover:bg-[#e5c453] disabled:opacity-60 transition-colors cursor-pointer"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                  />
                </svg>
                <span>
                  {submitting
                    ? 'Conectando con Google...'
                    : isRegister
                    ? 'Registrarse con Cuenta de Google'
                    : 'Ingresar con Cuenta de Google'}
                </span>
              </button>
            </div>
          )}

          {!needsUsername && (
            <div className="mt-6 border-t border-slate-800 pt-5 text-center text-xs text-slate-400">
              {isRegister ? (
                <span>
                  ¿Ya tienes cuenta?{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('/login')}
                    className="font-semibold text-[#d4af37] hover:underline cursor-pointer"
                  >
                    Inicia sesión con Google aquí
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
                    Regístrate gratis con Google
                  </button>
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
