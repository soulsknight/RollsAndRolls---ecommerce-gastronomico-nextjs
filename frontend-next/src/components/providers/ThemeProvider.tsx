'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { buildTenantThemeVars, type ThemeMode } from '@/lib/theme/brand-colors';
import { useBootstrap } from './BootstrapProvider';

export const THEME_STORAGE_KEY = 'sushi1010_theme';
export const THEME_COOKIE_NAME = 'sushi1010_theme';

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
  isHydrated: boolean;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyDocumentTheme(theme: ThemeMode, vars: Record<string, string>) {
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  for (const [prop, val] of Object.entries(vars)) {
    root.style.setProperty(prop, val);
  }
}

export function ThemeProvider({
  initialTheme = 'light',
  children
}: {
  initialTheme?: ThemeMode;
  children: ReactNode;
}) {
  const { branding } = useBootstrap();
  const [theme, setThemeState] = useState<ThemeMode>(initialTheme);
  const [isHydrated, setIsHydrated] = useState(false);

  const persistTheme = useCallback((next: ThemeMode) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota errors
    }
    document.cookie = `${THEME_COOKIE_NAME}=${next}; path=/; max-age=31536000; SameSite=Lax`;
  }, []);

  useEffect(() => {
    setIsHydrated(true);
    try {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'light' || stored === 'dark') {
        if (stored !== initialTheme) {
          setThemeState(stored);
        }
        document.cookie = `${THEME_COOKIE_NAME}=${stored}; path=/; max-age=31536000; SameSite=Lax`;
      }
    } catch {
      // Ignore storage errors
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY && (event.newValue === 'light' || event.newValue === 'dark')) {
        setThemeState(event.newValue);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [initialTheme]);

  useEffect(() => {
    const vars = buildTenantThemeVars(branding.colors, theme, branding.fontFamily);
    applyDocumentTheme(theme, vars);
    window.dispatchEvent(new CustomEvent('sushi1010:theme-changed', { detail: { theme } }));
  }, [theme, branding.colors, branding.fontFamily]);

  const setTheme = useCallback(
    (next: ThemeMode) => {
      setThemeState(next);
      persistTheme(next);
    },
    [persistTheme]
  );

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      persistTheme(next);
      return next;
    });
  }, [persistTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, setTheme, toggleTheme, isHydrated }),
    [theme, setTheme, toggleTheme, isHydrated]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
