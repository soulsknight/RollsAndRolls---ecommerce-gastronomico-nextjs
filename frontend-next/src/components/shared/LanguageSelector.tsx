'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import { SUPPORTED_LOCALES, type SupportedLocale } from '@/i18n';

export interface LanguageSelectorProps {
  className?: string;
  supportedLocales?: readonly SupportedLocale[];
  compactOnMobile?: boolean;
}

const LOCALE_LABELS: Record<SupportedLocale, string> = {
  es: 'Español',
  en: 'English',
  pt: 'Português',
  ht: 'Kreyòl Ayisyen'
};

export function LanguageSelector({
  className = '',
  supportedLocales = SUPPORTED_LOCALES,
  compactOnMobile = true
}: LanguageSelectorProps) {
  const { locale, setLocale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listboxId = useId();

  const localesList = supportedLocales.length > 0 ? supportedLocales : SUPPORTED_LOCALES;

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleOutsideClick = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleOptionKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = (index + 1) % localesList.length;
      optionRefs.current[next]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = (index - 1 + localesList.length) % localesList.length;
      optionRefs.current[prev]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      optionRefs.current[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      optionRefs.current[localesList.length - 1]?.focus();
    }
  };

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`.trim()}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={t('nav.languageLabel')}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold tracking-wide text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
      >
        <Globe className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]" aria-hidden="true" />
        <span className={compactOnMobile ? 'uppercase' : 'uppercase'}>{locale.toUpperCase()}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={t('nav.languageLabel')}
          className="absolute right-0 z-50 mt-2 w-48 overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] py-1 shadow-[var(--shadow-lg)]"
        >
          {localesList.map((code, index) => {
            const selected = code === locale;
            return (
              <button
                key={code}
                ref={(el) => {
                  optionRefs.current[index] = el;
                }}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  setLocale(code);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                onKeyDown={(event) => handleOptionKeyDown(index, event)}
                className={`flex min-h-[44px] w-full items-center justify-between px-3.5 text-left text-sm transition-colors hover:bg-[var(--bg-elevated)] ${
                  selected
                    ? 'font-semibold text-[var(--color-primary-text)] bg-[var(--bg-elevated)]/60'
                    : 'text-[var(--text-main)]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <span className="inline-block w-6 text-xs font-bold uppercase text-[var(--text-muted)]">
                    {code}
                  </span>
                  <span>{LOCALE_LABELS[code]}</span>
                </span>
                {selected && (
                  <Check className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
