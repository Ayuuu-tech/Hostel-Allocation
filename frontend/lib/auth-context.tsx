'use client';

import type { AuthResponse, LoginResult, OtpChallengeView, OtpRequired, SessionUser } from '@haas/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, refreshSession, setAccessToken } from './api';

interface AuthState {
  user: SessionUser | null;
  loading: boolean;
  /** Signs in, or returns the emailed-code challenge when the server asks for one. */
  login: (email: string, password: string) => Promise<SessionUser | OtpRequired>;
  /** Always answers with a sign-up code challenge; the session starts at verifyOtp. */
  register: (data: { name: string; email: string; password: string }) => Promise<OtpRequired>;
  verifyOtp: (challengeId: string, code: string, trustDevice?: boolean) => Promise<SessionUser>;
  resendOtp: (challengeId: string) => Promise<OtpChallengeView>;
  logout: () => Promise<void>;
  /** Replace the cached user after a server-side change (e.g. registration completed). */
  setUser: (user: SessionUser) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  // Restore the session from the refresh cookie on first load.
  useEffect(() => {
    refreshSession().then((s) => {
      setUser(s?.user ?? null);
      setLoading(false);
    });
  }, []);

  const accept = useCallback((s: AuthResponse) => {
    setAccessToken(s.accessToken);
    setUser(s.user);
    return s.user;
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      login: (email, password) =>
        api<LoginResult>('/auth/login', { method: 'POST', body: { email, password } }).then((r) => ('otpRequired' in r ? r : accept(r))),
      register: (data) => api<OtpRequired>('/auth/register', { method: 'POST', body: data }),
      verifyOtp: (challengeId, code, trustDevice) =>
        api<AuthResponse>('/auth/otp/verify', { method: 'POST', body: { challengeId, code, ...(trustDevice && { trustDevice: true }) } }).then(accept),
      resendOtp: (challengeId) => api<OtpChallengeView>('/auth/otp/resend', { method: 'POST', body: { challengeId } }),
      logout: async () => {
        await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
        setAccessToken(null);
        setUser(null);
      },
      setUser,
    }),
    [user, loading, accept],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
