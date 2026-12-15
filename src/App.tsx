import { useCallback, useEffect, useState } from 'react';
import { Navbar } from './components/Navbar';
import { OnboardingTourModal } from './components/OnboardingTourModal';
import { PremiumModal } from './components/PremiumModal';
import { AuthProvider, useAuth } from './context/AuthContext';
import { apiRequest } from './lib/api';
import { AdminPage } from './pages/AdminPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { LandingPage } from './pages/LandingPage';
import { MatchRoomPage } from './pages/MatchRoomPage';
import type { UserProfile } from './types';

function AppShell() {
  const { user, whatsappPhone, loading, setUser } = useAuth();
  const [path, setPath] = useState<string>(() => window.location.pathname || '/');
  const [guideOpen, setGuideOpen] = useState(false);
  const [premiumOpen, setPremiumOpen] = useState(false);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPath(nextPath);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setPath(window.location.pathname || '/');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Route protection
  useEffect(() => {
    if (loading) return;
    const isAuthRoute = path === '/login' || path === '/register';
    const isProtectedRoute =
      path === '/dashboard' || path === '/admin' || path.startsWith('/match/');

    if (user && (path === '/' || isAuthRoute)) {
      navigate('/dashboard');
    } else if (!user && isProtectedRoute) {
      navigate('/login');
    }
  }, [loading, navigate, path, user]);

  // Automatic Onboarding Tour when tutorial_completed === 0
  const searchParams = new URLSearchParams(window.location.search);
  const skipAutoTour = searchParams.get('autostart') === '1';
  const showFirstTimeTour = Boolean(
    user && user.tutorial_completed === 0 && !skipAutoTour && path === '/dashboard'
  );

  const handleCompleteTour = async () => {
    if (user && user.tutorial_completed === 0) {
      try {
        const res = await apiRequest<{ user: UserProfile }>('/api/auth/tutorial-complete', {
          method: 'POST',
        });
        setUser(res.user);
      } catch {
        setUser((prev) => (prev ? { ...prev, tutorial_completed: 1 } : null));
      }
    }
    setGuideOpen(false);
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090d16]">
        <p className="text-sm text-slate-400">Cargando Tribunal Digital...</p>
      </div>
    );
  }

  const matchMatch = path.match(/^\/match\/(\d+)$/);
  const activeMatchId = matchMatch ? Number(matchMatch[1]) : null;

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#090d16] text-slate-100">
      <Navbar
        currentPath={path}
        onNavigate={navigate}
        onOpenGuide={() => setGuideOpen(true)}
        onOpenPremium={() => setPremiumOpen(true)}
      />

      {path === '/' && !user && <LandingPage onNavigate={navigate} />}
      {path === '/login' && !user && <AuthPage mode="login" onNavigate={navigate} />}
      {path === '/register' && !user && <AuthPage mode="register" onNavigate={navigate} />}
      {user && path === '/dashboard' && (
        <DashboardPage onNavigate={navigate} onOpenPremium={() => setPremiumOpen(true)} />
      )}
      {user && activeMatchId !== null && (
        <MatchRoomPage
          matchId={activeMatchId}
          onNavigate={navigate}
          onOpenPremium={() => setPremiumOpen(true)}
        />
      )}
      {user && path === '/admin' && <AdminPage onNavigate={navigate} />}

      <OnboardingTourModal
        isOpen={showFirstTimeTour || guideOpen}
        isFirstTime={showFirstTimeTour && !guideOpen}
        onComplete={handleCompleteTour}
        onClose={() => setGuideOpen(false)}
      />

      {user && (
        <PremiumModal
          isOpen={premiumOpen}
          onClose={() => setPremiumOpen(false)}
          username={user.username}
          whatsappPhone={whatsappPhone}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
