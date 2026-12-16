import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, googleProvider } from '../lib/firebase';
import {
  claimUsernameAndCreateAccount,
  heartbeatPresence,
  loadOrBootstrapUserAccount,
  mapUserDocPublic,
} from '../lib/store';
import type { UserProfile } from '../types';

export interface BannedAppealInfo {
  username: string;
  whatsappPhone: string;
  message: string;
}

interface AuthContextValue {
  fbUser: FirebaseUser | null;
  user: UserProfile | null;
  needsUsername: boolean;
  whatsappPhone: string;
  loading: boolean;
  bannedAppeal: BannedAppealInfo | null;
  clearBannedAppeal: () => void;
  signInWithGoogle: () => Promise<void>;
  completeUsernameSetup: (
    desiredUsername: string,
    fullName: string,
    phoneNumber: string
  ) => Promise<UserProfile>;
  refreshMe: () => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [needsUsername, setNeedsUsername] = useState(false);
  const [whatsappPhone, setWhatsappPhone] = useState('51986460981');
  const [loading, setLoading] = useState(true);
  const [bannedAppeal, setBannedAppeal] = useState<BannedAppealInfo | null>(null);

  const whatsappRef = useRef(whatsappPhone);
  whatsappRef.current = whatsappPhone;

  const clearBannedAppeal = useCallback(() => {
    setBannedAppeal(null);
  }, []);

  const syncFromFirebaseUser = useCallback(async (currentFbUser: FirebaseUser | null) => {
    if (!currentFbUser) {
      setFbUser(null);
      setUser(null);
      setNeedsUsername(false);
      setLoading(false);
      return;
    }

    try {
      const res = await loadOrBootstrapUserAccount(currentFbUser);
      if (res.whatsappPhone) {
        setWhatsappPhone(res.whatsappPhone);
      }

      if (res.bannedMessage) {
        setBannedAppeal({
          username: res.user?.username || '',
          whatsappPhone: res.whatsappPhone,
          message: res.bannedMessage,
        });
        setUser(null);
        setNeedsUsername(false);
        setFbUser(null);
        await signOut(auth).catch(() => {});
        return;
      }

      setFbUser(currentFbUser);
      if (res.user) {
        setUser(res.user);
        setNeedsUsername(false);
        setBannedAppeal(null);
      } else {
        setUser(null);
        setNeedsUsername(res.needsUsername);
        setBannedAppeal(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentFbUser) => {
      void syncFromFirebaseUser(currentFbUser);
    });
    return () => unsub();
  }, [syncFromFirebaseUser]);

  // Real-time user account listener so Admin score edits, rank updates, premium, and bans reflect instantly everywhere
  useEffect(() => {
    if (!fbUser || !user?.id || needsUsername) return;
    const unsubUser = onSnapshot(
      doc(db, 'users', user.id),
      (snap) => {
        if (!snap.exists()) return;
        const fresh = mapUserDocPublic(user.id, snap.data());
        if (fresh.is_banned === 1) {
          setBannedAppeal({
            username: fresh.username,
            whatsappPhone: whatsappRef.current,
            message: 'Tu cuenta ha sido suspendida por el administrador del Tribunal Digital.',
          });
          setUser(null);
          setNeedsUsername(false);
          setFbUser(null);
          void signOut(auth).catch(() => {});
          return;
        }
        setUser(fresh);
      },
      () => {
        // Ignore transient listener errors while auth refreshes
      }
    );
    return () => unsubUser();
  }, [fbUser, user?.id, needsUsername]);

  const refreshMe = useCallback(async () => {
    await syncFromFirebaseUser(auth.currentUser);
  }, [syncFromFirebaseUser]);

  const signInWithGoogle = useCallback(async () => {
    setBannedAppeal(null);
    await signInWithPopup(auth, googleProvider);
  }, []);

  const completeUsernameSetup = useCallback(
    async (
      desiredUsername: string,
      fullName: string,
      phoneNumber: string
    ): Promise<UserProfile> => {
      const current = auth.currentUser;
      if (!current) {
        throw new Error('Primero debes iniciar sesión con tu cuenta de Google.');
      }
      const created = await claimUsernameAndCreateAccount(
        current,
        desiredUsername,
        fullName,
        phoneNumber
      );
      setUser(created);
      setNeedsUsername(false);
      setBannedAppeal(null);
      return created;
    },
    []
  );

  // Presence heartbeat every 20 seconds while logged in
  useEffect(() => {
    if (!user?.id || user.is_banned === 1) return;
    void heartbeatPresence(user.id);
    const interval = window.setInterval(() => {
      void heartbeatPresence(user.id);
    }, 20_000);
    return () => window.clearInterval(interval);
  }, [user?.id, user?.is_banned]);

  const logout = useCallback(async () => {
    try {
      await signOut(auth);
    } finally {
      setFbUser(null);
      setUser(null);
      setNeedsUsername(false);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        fbUser,
        user,
        needsUsername,
        whatsappPhone,
        loading,
        bannedAppeal,
        clearBannedAppeal,
        signInWithGoogle,
        completeUsernameSetup,
        refreshMe,
        setUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
