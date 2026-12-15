import { Scale } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface NavbarProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  onOpenGuide: () => void;
  onOpenPremium: () => void;
}

export function Navbar({ currentPath, onNavigate, onOpenGuide, onOpenPremium }: NavbarProps) {
  const { user, logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    onNavigate('/');
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-[#090d16]">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 py-3.5 sm:px-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => onNavigate(user ? '/dashboard' : '/')}
          className="flex items-center gap-2.5 text-left font-judicial text-xl font-bold tracking-wide text-[#d4af37] whitespace-nowrap shrink-0 hover:text-[#ebd072] transition-colors cursor-pointer"
        >
          <Scale className="h-5 w-5 text-[#d4af37] shrink-0" aria-hidden="true" />
          <span>IUS DEBATE PERÚ</span>
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav
          aria-label="Navegación principal"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300"
        >
          {user ? (
            <>
              <button
                type="button"
                onClick={() => onNavigate('/dashboard')}
                className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  currentPath === '/dashboard'
                    ? 'text-[#d4af37] underline underline-offset-8'
                    : 'hover:text-white'
                }`}
              >
                Lobby Judicial
              </button>
              <button
                type="button"
                onClick={onOpenGuide}
                className="whitespace-nowrap shrink-0 hover:text-white transition-colors cursor-pointer"
              >
                Guía del Juego
              </button>
              {user.is_premium === 0 && (
                <button
                  type="button"
                  onClick={onOpenPremium}
                  className="whitespace-nowrap shrink-0 text-[#d4af37] hover:text-[#f0d67a] transition-colors cursor-pointer"
                >
                  Ser Premium
                </button>
              )}
              {user.role === 'ADMIN' && (
                <button
                  type="button"
                  onClick={() => onNavigate('/admin')}
                  className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    currentPath === '/admin'
                      ? 'text-[#d4af37] underline underline-offset-8'
                      : 'hover:text-white'
                  }`}
                >
                  Administración
                </button>
              )}
            </>
          ) : (
            <>
              <a
                href="#mecanica"
                onClick={(e) => {
                  if (currentPath !== '/') {
                    e.preventDefault();
                    onNavigate('/');
                  }
                }}
                className="whitespace-nowrap shrink-0 hover:text-white transition-colors"
              >
                Audiencias
              </a>
              <a
                href="#ramas"
                onClick={(e) => {
                  if (currentPath !== '/') {
                    e.preventDefault();
                    onNavigate('/');
                  }
                }}
                className="whitespace-nowrap shrink-0 hover:text-white transition-colors"
              >
                Ramas del Derecho
              </a>
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="whitespace-nowrap shrink-0 hover:text-white transition-colors cursor-pointer"
              >
                Iniciar Sesión
              </button>
            </>
          )}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-4 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 hover:border-[#d4af37]/60 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Cerrar Sesión
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('/register')}
              className="rounded-lg bg-[#d4af37] px-4 py-2 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Crear Cuenta
            </button>
          )}
        </div>
      </div>

      {/* Compact mobile nav bar when authenticated */}
      {user && (
        <div className="flex md:hidden items-center justify-between gap-2 border-t border-slate-800/80 px-4 py-2 text-xs text-slate-300 overflow-x-auto">
          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            className={`whitespace-nowrap shrink-0 px-2 py-1 rounded ${
              currentPath === '/dashboard' ? 'text-[#d4af37] font-semibold' : ''
            }`}
          >
            Lobby Judicial
          </button>
          <button
            type="button"
            onClick={onOpenGuide}
            className="whitespace-nowrap shrink-0 px-2 py-1"
          >
            Guía del Juego
          </button>
          {user.is_premium === 0 && (
            <button
              type="button"
              onClick={onOpenPremium}
              className="whitespace-nowrap shrink-0 px-2 py-1 text-[#d4af37] font-medium"
            >
              Ser Premium
            </button>
          )}
          {user.role === 'ADMIN' && (
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className={`whitespace-nowrap shrink-0 px-2 py-1 ${
                currentPath === '/admin' ? 'text-[#d4af37] font-semibold' : ''
              }`}
            >
              Administración
            </button>
          )}
        </div>
      )}
    </header>
  );
}
