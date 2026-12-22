'use client';

import { useEffect, useRef } from 'react';
import { useI18n } from '@/components/providers/I18nProvider';

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: 'light' | 'dark' | 'auto';
      callback?: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    }
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export interface TurnstileWidgetProps {
  enabled?: boolean;
  siteKey?: string | null;
  theme?: 'light' | 'dark' | 'auto';
  resetKey?: number | string;
  onTokenChange: (token: string) => void;
  onError?: () => void;
  className?: string;
}

let turnstileScriptPromise: Promise<TurnstileApi | null> | null = null;

function loadTurnstileScript(): Promise<TurnstileApi | null> {
  if (typeof window === 'undefined') {
    return Promise.resolve(null);
  }
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }
  if (turnstileScriptPromise) {
    return turnstileScriptPromise;
  }

  turnstileScriptPromise = new Promise((resolve) => {
    const existing = document.getElementById('cf-turnstile-script') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(window.turnstile ?? null), { once: true });
      existing.addEventListener('error', () => resolve(null), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.id = 'cf-turnstile-script';
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(window.turnstile ?? null);
    script.onerror = () => {
      turnstileScriptPromise = null;
      resolve(null);
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export function TurnstileWidget({
  enabled = true,
  siteKey,
  theme = 'light',
  resetKey,
  onTokenChange,
  onError,
  className = ''
}: TurnstileWidgetProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const callbacksRef = useRef({ onTokenChange, onError });

  callbacksRef.current = { onTokenChange, onError };

  useEffect(() => {
    if (!enabled || !siteKey) {
      callbacksRef.current.onTokenChange('');
      return;
    }

    let cancelled = false;

    void loadTurnstileScript().then((api) => {
      if (cancelled || !api || !containerRef.current) {
        return;
      }

      if (widgetIdRef.current) {
        try {
          api.remove(widgetIdRef.current);
        } catch {
          // Ignore stale widget removal
        }
        widgetIdRef.current = null;
      }

      widgetIdRef.current = api.render(containerRef.current, {
        sitekey: siteKey,
        theme,
        callback: (token: string) => {
          callbacksRef.current.onTokenChange(token);
        },
        'expired-callback': () => {
          callbacksRef.current.onTokenChange('');
        },
        'error-callback': () => {
          callbacksRef.current.onTokenChange('');
          callbacksRef.current.onError?.();
        }
      });
    });

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore cleanup errors
        }
        widgetIdRef.current = null;
      }
    };
  }, [enabled, siteKey, theme]);

  useEffect(() => {
    if (resetKey === undefined || !widgetIdRef.current || !window.turnstile) {
      return;
    }
    try {
      window.turnstile.reset(widgetIdRef.current);
      callbacksRef.current.onTokenChange('');
    } catch {
      // Ignore reset errors
    }
  }, [resetKey]);

  if (!enabled || !siteKey) {
    return null;
  }

  return (
    <div
      role="group"
      aria-label={t('adminAuth.turnstileRequired')}
      className={`min-h-[65px] ${className}`.trim()}
    >
      <div ref={containerRef} />
    </div>
  );
}
