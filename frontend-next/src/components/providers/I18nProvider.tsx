'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import {
  formatCurrencyValue,
  formatDateValue,
  getDictionary,
  isSupportedLocale,
  LOCALE_COOKIE_NAME,
  LOCALE_STORAGE_KEY,
  normalizeLocale,
  translate,
  type SupportedLocale,
  type TranslationKey
} from '@/i18n';
import { useBootstrap } from './BootstrapProvider';

interface I18nContextValue {
  locale: SupportedLocale;
  setLocale: (next: SupportedLocale) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  formatCurrency: (amount: number, currency?: string) => string;
  formatDate: (value: string | number | Date, options?: Intl.DateTimeFormatOptions) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  initialLocale,
  children
}: {
  initialLocale?: SupportedLocale;
  children: ReactNode;
}) {
  const { bootstrap, tenant } = useBootstrap();
  const defaultLocale = normalizeLocale(initialLocale || bootstrap.i18n?.defaultLocale, 'es');
  const [locale, setLocaleState] = useState<SupportedLocale>(defaultLocale);
  const defaultLocaleRef = useRef(defaultLocale);
  defaultLocaleRef.current = defaultLocale;

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (isSupportedLocale(stored)) {
        if (stored !== defaultLocaleRef.current) {
          setLocaleState(stored);
        }
        document.cookie = `${LOCALE_COOKIE_NAME}=${stored}; path=/; max-age=31536000; SameSite=Lax`;
        document.documentElement.lang = stored;
      }
    } catch {
      // Ignore storage access errors
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.key === LOCALE_STORAGE_KEY && isSupportedLocale(event.newValue)) {
        setLocaleState(event.newValue);
        document.cookie = `${LOCALE_COOKIE_NAME}=${event.newValue}; path=/; max-age=31536000; SameSite=Lax`;
        document.documentElement.lang = event.newValue;
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const setLocale = useCallback((next: SupportedLocale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
    document.cookie = `${LOCALE_COOKIE_NAME}=${next}; path=/; max-age=31536000; SameSite=Lax`;
    document.documentElement.lang = next;
  }, []);

  const dictionary = useMemo(() => getDictionary(locale), [locale]);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(dictionary, key, vars),
    [dictionary]
  );

  const formatCurrency = useCallback(
    (amount: number, currency?: string) =>
      formatCurrencyValue(amount, locale, currency || tenant.currency || 'CLP'),
    [locale, tenant.currency]
  );

  const formatDate = useCallback(
    (value: string | number | Date, options?: Intl.DateTimeFormatOptions) =>
      formatDateValue(value, locale, tenant.timezone || 'America/Santiago', options),
    [locale, tenant.timezone]
  );

  const value = useMemo<I18nContextValue>(
    () => ({ locale, setLocale, t, formatCurrency, formatDate }),
    [locale, setLocale, t, formatCurrency, formatDate]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within I18nProvider');
  }
  return ctx;
}
