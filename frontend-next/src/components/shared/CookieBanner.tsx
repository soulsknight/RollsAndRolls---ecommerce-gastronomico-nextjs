'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronUp, Info, Lock, ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';

export const COOKIE_CONSENT_STORAGE_KEY = 'cookie_consent';
export const OPEN_COOKIE_SETTINGS_EVENT = 'sushi1010:open-cookie-settings';

export interface CookieConsentState {
  essential: true;
  analytics: boolean;
  marketing: boolean;
  updatedAt: string;
}

export interface CookieBannerProps {
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

type ActivePanel = 'none' | 'prefs' | 'info';

function readCookieConsent(): CookieConsentState | null {
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<CookieConsentState>;
    if (typeof parsed.analytics !== 'boolean' || typeof parsed.marketing !== 'boolean') {
      return null;
    }
    return {
      essential: true,
      analytics: parsed.analytics,
      marketing: parsed.marketing,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString()
    };
  } catch {
    return null;
  }
}

function writeCookieConsent(analytics: boolean, marketing: boolean): CookieConsentState {
  const payload: CookieConsentState = {
    essential: true,
    analytics,
    marketing,
    updatedAt: new Date().toISOString()
  };
  try {
    window.localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent('sushi1010:cookie-consent-updated', { detail: payload }));
  return payload;
}

export function triggerOpenCookieSettings(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_COOKIE_SETTINGS_EVENT));
  }
}

export function CookieBanner({ isOpen: controlledOpen, onOpenChange }: CookieBannerProps) {
  const { t } = useI18n();
  const [internalOpen, setInternalOpen] = useState(false);
  const [hasSavedChoice, setHasSavedChoice] = useState(false);
  const [activePanel, setActivePanel] = useState<ActivePanel>('none');
  const [analyticsEnabled, setAnalyticsEnabled] = useState(false);
  const [marketingEnabled, setMarketingEnabled] = useState(false);

  const prefsBtnRef = useRef<HTMLButtonElement | null>(null);
  const infoBtnRef = useRef<HTMLButtonElement | null>(null);

  const isVisible = controlledOpen !== undefined ? controlledOpen : internalOpen;

  const setOpenState = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) {
        setInternalOpen(next);
      }
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange]
  );

  useEffect(() => {
    const existing = readCookieConsent();
    if (existing) {
      setHasSavedChoice(true);
      setAnalyticsEnabled(existing.analytics);
      setMarketingEnabled(existing.marketing);
      onOpenChange?.(false);
    } else if (controlledOpen === undefined) {
      setInternalOpen(true);
      onOpenChange?.(true);
    }

    const handleOpenEvent = () => {
      const saved = readCookieConsent();
      if (saved) {
        setHasSavedChoice(true);
        setAnalyticsEnabled(saved.analytics);
        setMarketingEnabled(saved.marketing);
      }
      setActivePanel('prefs');
      setOpenState(true);
    };

    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, handleOpenEvent);
    return () => window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, handleOpenEvent);
  }, [controlledOpen, setOpenState]);

  useEffect(() => {
    if (!isVisible) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      if (activePanel !== 'none') {
        const prevPanel = activePanel;
        setActivePanel('none');
        if (prevPanel === 'prefs') {
          prefsBtnRef.current?.focus();
        } else {
          infoBtnRef.current?.focus();
        }
      } else if (hasSavedChoice) {
        setOpenState(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [activePanel, hasSavedChoice, isVisible, setOpenState]);

  const handleSaveAndClose = (analytics: boolean, marketing: boolean) => {
    writeCookieConsent(analytics, marketing);
    setAnalyticsEnabled(analytics);
    setMarketingEnabled(marketing);
    setHasSavedChoice(true);
    setActivePanel('none');
    setOpenState(false);
  };

  if (!isVisible) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={t('cookie.ariaLabel')}
      className="fixed inset-x-0 bottom-0 z-50 border-t border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)]"
    >
      <div className="mx-auto max-w-[var(--container-max)] px-4 py-4">
        {activePanel === 'prefs' && (
          <div
            id="cookie-prefs-panel"
            className="mb-4 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] p-4"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--text-main)]">{t('cookie.prefsTitle')}</h3>
              <button
                type="button"
                onClick={() => {
                  setActivePanel('none');
                  prefsBtnRef.current?.focus();
                }}
                aria-label={t('cookie.collapsePanel')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-main)]"
              >
                <ChevronUp className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{t('cookie.essentialName')}</span>
                  <span className="inline-flex items-center gap-1 rounded-[var(--radius-full)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-muted)]">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('cookie.essentialLocked')}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-[var(--text-muted)]">{t('cookie.essentialDesc')}</p>
              </div>

              <label
                htmlFor="cookie-toggle-analytics"
                className="flex cursor-pointer flex-col justify-between rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{t('cookie.analyticsName')}</span>
                  <input
                    id="cookie-toggle-analytics"
                    type="checkbox"
                    checked={analyticsEnabled}
                    onChange={(e) => setAnalyticsEnabled(e.target.checked)}
                    className="h-5 w-5 accent-[var(--color-primary)]"
                  />
                </div>
                <p className="mt-1.5 text-xs text-[var(--text-muted)]">{t('cookie.analyticsDesc')}</p>
              </label>

              <label
                htmlFor="cookie-toggle-marketing"
                className="flex cursor-pointer flex-col justify-between rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{t('cookie.marketingName')}</span>
                  <input
                    id="cookie-toggle-marketing"
                    type="checkbox"
                    checked={marketingEnabled}
                    onChange={(e) => setMarketingEnabled(e.target.checked)}
                    className="h-5 w-5 accent-[var(--color-primary)]"
                  />
                </div>
                <p className="mt-1.5 text-xs text-[var(--text-muted)]">{t('cookie.marketingDesc')}</p>
              </label>
            </div>

            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() => handleSaveAndClose(analyticsEnabled, marketingEnabled)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-secondary)] px-4 text-sm font-semibold text-[var(--color-secondary-foreground)] hover:bg-[var(--color-secondary-hover)]"
              >
                {t('cookie.savePrefs')}
              </button>
            </div>
          </div>
        )}

        {activePanel === 'info' && (
          <div
            id="cookie-info-panel"
            className="mb-4 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-main)]">
                  <Info className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                  {t('cookie.infoTitle')}
                </h3>
                <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                  {t('cookie.infoBodyPrefix')}
                  <Link
                    href="/contacto"
                    className="font-semibold text-[var(--color-primary-text)] underline underline-offset-2"
                  >
                    {t('cookie.infoBodyContactLink')}
                  </Link>
                  {t('cookie.infoBodySuffix')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActivePanel('none');
                  infoBtnRef.current?.focus();
                }}
                aria-label={t('cookie.closeInfo')}
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-main)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[var(--text-main)]">{t('cookie.title')}</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-muted)]">
                {t('cookie.description')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              ref={infoBtnRef}
              type="button"
              aria-expanded={activePanel === 'info'}
              aria-controls="cookie-info-panel"
              onClick={() => setActivePanel((prev) => (prev === 'info' ? 'none' : 'info'))}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
            >
              <Info className="h-4 w-4" aria-hidden="true" />
              {t('cookie.moreInfo')}
            </button>

            <button
              ref={prefsBtnRef}
              type="button"
              aria-expanded={activePanel === 'prefs'}
              aria-controls="cookie-prefs-panel"
              onClick={() => setActivePanel((prev) => (prev === 'prefs' ? 'none' : 'prefs'))}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              {t('cookie.preferences')}
            </button>

            <button
              type="button"
              onClick={() => handleSaveAndClose(false, false)}
              className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 text-xs font-semibold text-[var(--text-main)] hover:opacity-90"
            >
              {t('cookie.reject')}
            </button>

            <button
              type="button"
              onClick={() => handleSaveAndClose(true, true)}
              className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-xs font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)]"
            >
              {t('cookie.accept')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
