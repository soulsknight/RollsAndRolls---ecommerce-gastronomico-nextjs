'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { authApi } from '@/lib/api/auth';
import { hasAdminPanelAccess, hasOperationalAccess, isTenantAdmin } from '@/lib/rbac';
import type { AuthMeResponse, AuthUserDto } from '@/types/api';

const AUTH_SYNC_CHANNEL = 'sushi1010:auth-sync';
const AUTH_SYNC_STORAGE_KEY = 'sushi1010_auth_sync_ts';

interface AuthContextValue {
  user: AuthUserDto | null;
  authenticated: boolean;
  googleOAuthConfigured: boolean;
  needsOnboarding: boolean;
  isLoading: boolean;
  hasOperationalRole: boolean;
  hasAdminRole: boolean;
  isTenantAdminRole: boolean;
  refreshSession: () => Promise<AuthMeResponse | null>;
  logout: () => Promise<void>;
  setUserState: (user: AuthUserDto | null, needsOnboarding?: boolean) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [googleOAuthConfigured, setGoogleOAuthConfigured] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const broadcastAuthSync = useCallback((type: 'updated' | 'logged_out') => {
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel(AUTH_SYNC_CHANNEL);
        ch.postMessage({ type, ts: Date.now() });
        ch.close();
      }
      window.localStorage.setItem(AUTH_SYNC_STORAGE_KEY, `${type}:${Date.now()}`);
    } catch {
      // Ignore storage / BroadcastChannel restrictions
    }
  }, []);

  const refreshSession = useCallback(async (): Promise<AuthMeResponse | null> => {
    try {
      const res = await authApi.getMe();
      setUser(res.authenticated ? res.user : null);
      setGoogleOAuthConfigured(Boolean(res.googleOAuthConfigured));
      setNeedsOnboarding(Boolean(res.needsOnboarding));
      return res;
    } catch {
      setUser(null);
      setNeedsOnboarding(false);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const setUserState = useCallback(
    (nextUser: AuthUserDto | null, nextOnboarding = false) => {
      setUser(nextUser);
      setNeedsOnboarding(nextOnboarding);
      setIsLoading(false);
      broadcastAuthSync(nextUser ? 'updated' : 'logged_out');
      window.dispatchEvent(
        new CustomEvent(nextUser ? 'sushi1010:session-updated' : 'sushi1010:session-logged-out')
      );
    },
    [broadcastAuthSync]
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Clear client state even if backend session already expired
    }
    setUserState(null, false);
  }, [setUserState]);

  useEffect(() => {
    void refreshSession();

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(AUTH_SYNC_CHANNEL);
        channel.onmessage = () => {
          void refreshSession();
        };
      } catch {
        channel = null;
      }
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.key === AUTH_SYNC_STORAGE_KEY) {
        void refreshSession();
      }
    };

    const handleSessionEvent = () => {
      void refreshSession();
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener('sushi1010:session-updated', handleSessionEvent);
    window.addEventListener('sushi1010:session-logged-out', handleSessionEvent);

    return () => {
      channel?.close();
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('sushi1010:session-updated', handleSessionEvent);
      window.removeEventListener('sushi1010:session-logged-out', handleSessionEvent);
    };
  }, [refreshSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      authenticated: Boolean(user),
      googleOAuthConfigured,
      needsOnboarding,
      isLoading,
      hasOperationalRole: user ? hasOperationalAccess(user.role) : false,
      hasAdminRole: user ? hasAdminPanelAccess(user.role) : false,
      isTenantAdminRole: user ? isTenantAdmin(user.role) : false,
      refreshSession,
      logout,
      setUserState
    }),
    [user, googleOAuthConfigured, needsOnboarding, isLoading, refreshSession, logout, setUserState]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
