'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Cookie, MapPin, Scale, ShieldCheck, Store, UtensilsCrossed } from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useBranchLocation } from '@/components/providers/BranchLocationProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useTheme } from '@/components/providers/ThemeProvider';
import { CookieBanner, triggerOpenCookieSettings } from '@/components/shared/CookieBanner';
import { LanguageSelector } from '@/components/shared/LanguageSelector';
import { LegalPolicyModal } from '@/components/shared/LegalPolicyModal';
import { ThemeToggle } from '@/components/shared/ThemeToggle';
import { WhatsAppFab } from '@/components/shared/WhatsAppFab';

export function StorefrontFoundationPreview({ isFallback }: { isFallback: boolean }) {
  const { tenant, branding, storeStatus, branches, enabledModules } = useBootstrap();
  const { selectedBranch, openBranchModal } = useBranchLocation();
  const { t } = useI18n();
  const { theme } = useTheme();

  const [logoSrc, setLogoSrc] = useState(branding.logoUrl || '/assets/logo.png');
  const [policyModalOpen, setPolicyModalOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)]">
      <header className="sticky top-0 z-30 border-b border-[var(--border-color)] bg-[var(--bg-surface)]/95 backdrop-blur-xs">
        <div className="mx-auto flex h-[var(--header-height)] max-w-[var(--container-max)] items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-3">
            <img
              src={logoSrc}
              alt={tenant.name}
              onError={() => setLogoSrc('/assets/logo.png')}
              className="h-10 w-10 rounded-full object-contain"
            />
            <div>
              <p className="text-sm font-bold leading-tight text-[var(--text-main)]">{tenant.name}</p>
              <p className="text-xs text-[var(--text-muted)]">
                {storeStatus.isOpen ? t('common.open') : t('common.closed')} · {tenant.slug}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <LanguageSelector />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[var(--container-max)] space-y-6 px-4 py-8 pb-24">
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-md)]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-full)] bg-[var(--color-primary)] px-3 py-1 text-xs font-semibold text-[var(--color-primary-foreground)]">
                <UtensilsCrossed className="h-3.5 w-3.5" aria-hidden="true" />
                {t('nav.menuCatalog')}
              </span>
              <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-main)]">
                {tenant.name}
              </h1>
              <p className="text-sm text-[var(--text-muted)]">
                {storeStatus.isOpen
                  ? t('catalog.welcomeScheduleOpen', {
                      open: storeStatus.openTime,
                      close: storeStatus.closeTime
                    })
                  : t('catalog.welcomeScheduleClosed', {
                      open: storeStatus.openTime,
                      close: storeStatus.closeTime
                    })}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openBranchModal}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-secondary)] px-4 text-sm font-semibold text-[var(--color-secondary-foreground)] hover:bg-[var(--color-secondary-hover)]"
              >
                <MapPin className="h-4 w-4" aria-hidden="true" />
                {selectedBranch ? selectedBranch.commune : t('nav.chooseBranch')}
              </button>

              <Link
                href="/admin/login"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--text-main)] hover:opacity-90"
              >
                <ShieldCheck className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                {t('footer.adminAccess')}
              </Link>
            </div>
          </div>

          {isFallback && (
            <p className="mt-4 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-muted)]">
              {t('common.offlineFallback')}
            </p>
          )}
        </section>

        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-main)]">
              <Store className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
              <span>{t('nav.ourBranches')}</span>
            </div>
            <p className="mt-2 text-2xl font-extrabold text-[var(--color-primary-text)]">{branches.length}</p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {theme === 'light' ? 'Light Mode Default' : 'Dark Mode'} · {tenant.currency}
            </p>
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-main)]">
              <CheckCircle2 className="h-4 w-4 text-[var(--color-secondary-text)]" aria-hidden="true" />
              <span>Tenant Modules</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
              Delivery: {enabledModules.delivery ? t('common.yes') : t('common.no')} · Pickup:{' '}
              {enabledModules.pickup ? t('common.yes') : t('common.no')} · KDS:{' '}
              {enabledModules.kds ? t('common.yes') : t('common.no')}
            </p>
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
            <p className="text-sm font-bold text-[var(--text-main)]">{t('footer.legalPolicies')}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPolicyModalOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-main)] hover:opacity-90"
              >
                <Scale className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                {t('footer.legalPolicies')}
              </button>

              <button
                type="button"
                onClick={triggerOpenCookieSettings}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-main)] hover:opacity-90"
              >
                <Cookie className="h-4 w-4 text-[var(--color-secondary-text)]" aria-hidden="true" />
                {t('footer.configureCookies')}
              </button>
            </div>
          </div>
        </section>
      </main>

      <LegalPolicyModal isOpen={policyModalOpen} onClose={() => setPolicyModalOpen(false)} />
      <CookieBanner />
      <WhatsAppFab branch={selectedBranch} tenantName={tenant.name} onRequestBranchPicker={openBranchModal} />
    </div>
  );
}
