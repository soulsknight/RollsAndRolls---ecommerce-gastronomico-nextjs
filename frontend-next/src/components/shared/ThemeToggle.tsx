'use client';

import { Moon, Sun } from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import { useTheme } from '@/components/providers/ThemeProvider';

export interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className = '' }: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const { t } = useI18n();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? t('nav.themeToLight') : t('nav.themeToDark')}
      aria-pressed={isDark}
      className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] ${className}`.trim()}
    >
      {isDark ? (
        <Sun className="h-5 w-5 text-[var(--color-accent-text)]" aria-hidden="true" />
      ) : (
        <Moon className="h-5 w-5 text-[var(--text-main)]" aria-hidden="true" />
      )}
    </button>
  );
}
