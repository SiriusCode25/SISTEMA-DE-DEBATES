import { useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { OnboardingTourModal } from './components/OnboardingTourModal';
import { PremiumModal } from './components/PremiumModal';
import { AuthProvider, useAuth } from './context/AuthContext';
import { markTutorialCompleted } from './lib/store';
import { AdminPage } from './pages/AdminPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { EventsPage } from './pages/EventsPage';
import { LandingPage } from './pages/LandingPage';
import { MatchRoomPage } from './pages/MatchRoomPage';

function AppShell() {
  const { user, needsUsername, whatsappPhone, loading, setUser } = useAuth();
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
      path === '/dashboard' ||
      path === '/events' ||
      path === '/admin' ||
      path.startsWith('/match/');

    if (needsUsername && path !== '/register' && path !== '/login') {
      navigate('/register');
      return;
    }

    if (user && (path === '/' || isAuthRoute)) {
      navigate('/dashboard');
    } else if (!user && !needsUsername && isProtectedRoute) {
      navigate('/login');
    }
  }, [loading, navigate, needsUsername, path, user]);

  // Automatic Onboarding Tour when tutorial_completed === 0
  const searchParams = new URLSearchParams(window.location.search);
  const skipAutoTour = searchParams.get('autostart') === '1';
  const showFirstTimeTour = Boolean(
    user && user.tutorial_completed === 0 && !skipAutoTour && path === '/dashboard'
  );

  const handleCompleteTour = async () => {
    if (user && user.tutorial_completed === 0) {
      try {
        const updated = await markTutorialCompleted(user.id);
        setUser(updated);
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

  const matchMatch = path.match(/^\/match\/([A-Za-z0-9_-]+)$/);
  const activeMatchId = matchMatch ? matchMatch[1] : null;

  return (
    <div className="min-h-screen overflow-x-clip bg-[#090d16] text-slate-100">
      <Navbar
        currentPath={path}
        onNavigate={navigate}
        onOpenGuide={() => setGuideOpen(true)}
        onOpenPremium={() => setPremiumOpen(true)}
      />

      {needsUsername && <AuthPage mode="register" onNavigate={navigate} />}
      {!needsUsername && path === '/' && !user && <LandingPage onNavigate={navigate} />}
      {!needsUsername && path === '/login' && !user && (
        <AuthPage mode="login" onNavigate={navigate} />
      )}
      {!needsUsername && path === '/register' && !user && (
        <AuthPage mode="register" onNavigate={navigate} />
      )}
      {user && path === '/dashboard' && (
        <DashboardPage onNavigate={navigate} onOpenPremium={() => setPremiumOpen(true)} />
      )}
      {user && path === '/events' && <EventsPage onNavigate={navigate} />}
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
    <ErrorBoundary>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
