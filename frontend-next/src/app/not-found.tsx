'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Compass, HelpCircle, MapPin, Scale } from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { LanguageSelector } from '@/components/shared/LanguageSelector';
import { LegalPolicyModal } from '@/components/shared/LegalPolicyModal';
import { ThemeToggle } from '@/components/shared/ThemeToggle';

export default function NotFoundPage() {
  const { tenant, branding } = useBootstrap();
  const { t } = useI18n();
  const [logoSrc, setLogoSrc] = useState(branding.logoUrl || '/assets/logo.png');
  const [policyOpen, setPolicyOpen] = useState(false);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-main)] text-[var(--text-main)]">
      <header className="border-b border-[var(--border-color)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex h-[var(--header-height)] max-w-[var(--container-max)] items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2.5">
            <img
              src={logoSrc}
              alt={tenant.name}
              onError={() => setLogoSrc('/assets/logo.png')}
              className="h-9 w-9 rounded-full object-contain"
            />
            <span className="text-sm font-bold">{tenant.name}</span>
          </Link>

          <div className="flex items-center gap-2">
            <LanguageSelector />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <section className="w-full max-w-lg rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-8 text-center shadow-[var(--shadow-lg)]">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-[var(--radius-full)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
            <Compass className="h-8 w-8" aria-hidden="true" />
          </div>
          <p className="text-xs font-bold uppercase tracking-widest text-[var(--color-primary-text)]">
            {t('notFound.codeLabel')}
          </p>
          <h1 className="mt-2 text-4xl font-extrabold tracking-tight text-[var(--text-main)]">404</h1>
          <h2 className="mt-2 text-xl font-bold text-[var(--text-main)]">{t('notFound.title')}</h2>
          <p className="mt-3 text-sm leading-relaxed text-[var(--text-muted)]">{t('notFound.description')}</p>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {t('notFound.backToMenu')}
            </Link>
            <Link
              href="/locales"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-5 text-sm font-semibold text-[var(--text-main)] hover:opacity-90"
            >
              <MapPin className="h-4 w-4 text-[var(--color-secondary-text)]" aria-hidden="true" />
              {t('notFound.viewBranches')}
            </Link>
          </div>

          <div className="mt-5">
            <Link
              href="/contacto"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 text-xs font-semibold text-[var(--color-primary-text)] underline underline-offset-4 hover:opacity-80"
            >
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
              {t('notFound.needHelp')}
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--border-color)] bg-[var(--bg-surface)] py-4">
        <div className="mx-auto flex max-w-[var(--container-max)] items-center justify-between px-4 text-xs text-[var(--text-muted)]">
          <span>
            {tenant.name} · {t('footer.allRightsReserved')}
          </span>
          <button
            type="button"
            onClick={() => setPolicyOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 font-semibold text-[var(--color-primary-text)] hover:underline"
          >
            <Scale className="h-4 w-4" aria-hidden="true" />
            {t('footer.legalPolicies')}
          </button>
        </div>
      </footer>

      <LegalPolicyModal isOpen={policyOpen} onClose={() => setPolicyOpen(false)} />
    </div>
  );
}
