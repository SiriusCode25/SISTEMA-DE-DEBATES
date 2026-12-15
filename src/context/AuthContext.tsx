import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../lib/api';
import type { UserProfile } from '../types';

export interface BannedAppealInfo {
  username: string;
  whatsappPhone: string;
  message: string;
}

interface AuthContextValue {
  user: UserProfile | null;
  whatsappPhone: string;
  loading: boolean;
  bannedAppeal: BannedAppealInfo | null;
  clearBannedAppeal: () => void;
  refreshMe: () => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [whatsappPhone, setWhatsappPhone] = useState('51986460981');
  const [loading, setLoading] = useState(true);
  const [bannedAppeal, setBannedAppeal] = useState<BannedAppealInfo | null>(null);

  const clearBannedAppeal = useCallback(() => {
    setBannedAppeal(null);
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: UserProfile; whatsapp_phone: string }>('/api/auth/me');
      setUser(data.user);
      if (data.whatsapp_phone) setWhatsappPhone(data.whatsapp_phone);
      if (data.user) setBannedAppeal(null);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACCOUNT_BANNED') {
        const phone =
          typeof err.data?.whatsapp_phone === 'string' && err.data.whatsapp_phone.trim()
            ? err.data.whatsapp_phone
            : whatsappPhone;
        const uname =
          typeof err.data?.username === 'string' && err.data.username.trim()
            ? err.data.username
            : '';
        setBannedAppeal({
          username: uname,
          whatsappPhone: phone,
          message: err.message,
        });
      }
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [whatsappPhone]);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        whatsappPhone,
        loading,
        bannedAppeal,
        clearBannedAppeal,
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
