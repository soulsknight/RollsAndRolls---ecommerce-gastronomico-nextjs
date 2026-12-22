'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Clock, CreditCard, Landmark, ShieldCheck } from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useBranchLocation } from '@/components/providers/BranchLocationProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import {
  buildWhatsAppConsultHref,
  InstagramIcon,
  WhatsAppIcon
} from '@/components/shared/BrandIcons';
import { triggerOpenCookieSettings } from '@/components/shared/CookieBanner';

export interface FooterProps {
  onOpenPolicies: (policyKey?: string) => void;
}

function parseTimeToMinutes(hhmm: string | undefined, fallback: number): number {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm.trim())) {
    return fallback;
  }
  const [h, m] = hhmm.trim().split(':').map((part) => Number.parseInt(part, 10));
  if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) {
    return fallback;
  }
  return h * 60 + m;
}

function computeIsWithinScheduleNow(
  openTime: string,
  closeTime: string,
  timezone: string
): boolean {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone || 'America/Santiago',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    });
    const nowStr = formatter.format(new Date());
    const nowMin = parseTimeToMinutes(nowStr, 12 * 60);
    const openMin = parseTimeToMinutes(openTime, 11 * 60);
    const closeMin = parseTimeToMinutes(closeTime, 23 * 60);
    if (openMin <= closeMin) {
      return nowMin >= openMin && nowMin < closeMin;
    }
    return nowMin >= openMin || nowMin < closeMin;
  } catch {
    return true;
  }
}

const PAYMENT_BADGES = [
  { src: '/assets/payments/webpay.png', alt: 'Webpay' },
  { src: '/assets/payments/transbank.png', alt: 'Transbank' },
  { src: '/assets/payments/mercadopago.svg', alt: 'Mercado Pago' },
  { src: '/assets/payments/onepay.png', alt: 'Onepay' }
] as const;

export function Footer({ onOpenPolicies }: FooterProps) {
  const { tenant, branding, storeStatus, branches } = useBootstrap();
  const { selectedBranch, openBranchModal } = useBranchLocation();
  const { t } = useI18n();

  const defaultBranchForWhatsApp =
    selectedBranch || (branches.length === 1 ? branches[0] : null);
  const whatsappConsultHref = buildWhatsAppConsultHref(defaultBranchForWhatsApp, tenant.name);

  const [logoSrc, setLogoSrc] = useState(branding.logoUrl || '/assets/logo.png');
  const [withinLiveHours, setWithinLiveHours] = useState<boolean>(storeStatus.withinSchedule);

  const timezone = tenant.timezone || storeStatus.timezone || 'America/Santiago';

  useEffect(() => {
    setLogoSrc(branding.logoUrl || '/assets/logo.png');
  }, [branding.logoUrl]);

  useEffect(() => {
    const updateClock = () => {
      setWithinLiveHours(
        computeIsWithinScheduleNow(storeStatus.openTime, storeStatus.closeTime, timezone)
      );
    };
    updateClock();
    const interval = window.setInterval(updateClock, 60_000);
    return () => window.clearInterval(interval);
  }, [storeStatus.closeTime, storeStatus.openTime, timezone]);

  const isPaused = Boolean(storeStatus.isManuallyPaused || (selectedBranch && !selectedBranch.isOpen));
  const isOpenLive = !isPaused && storeStatus.isOpen && withinLiveHours;

  const statusText = isPaused
    ? t('common.paused')
    : isOpenLive
      ? t('common.open')
      : t('common.closed');

  const statusToneClass = isPaused
    ? 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
    : isOpenLive
      ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
      : 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]';

  const statusDotClass = isPaused
    ? 'bg-[var(--color-warning)]'
    : isOpenLive
      ? 'bg-[var(--color-success)]'
      : 'bg-[var(--color-danger)]';

  return (
    <footer className="mt-auto border-t border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)]">
      <div className="mx-auto max-w-[var(--container-max)] px-4 py-10 sm:px-6">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {/* Column 1: Brand Summary */}
          <div className="space-y-3">
            <Link href="/" className="inline-flex items-center gap-2.5">
              <img
                src={logoSrc}
                alt={tenant.name}
                onError={() => {
                  if (logoSrc !== '/assets/logo.png') {
                    setLogoSrc('/assets/logo.png');
                  }
                }}
                className="h-10 w-10 shrink-0 rounded-full object-contain"
              />
              <span className="text-base font-extrabold tracking-tight">{tenant.name}</span>
            </Link>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              {t('footer.description')}
            </p>
          </div>

          {/* Column 2: Live America/Santiago Schedule */}
          <div className="space-y-2.5">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-main)]">
              <Clock className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
              <span>{t('footer.hoursTitle')}</span>
            </h3>
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-0.5 text-xs font-semibold ${statusToneClass}`}
              >
                <span className={`h-2 w-2 rounded-full ${statusDotClass}`} aria-hidden="true" />
                {statusText}
              </span>
            </div>
            <p className="text-sm text-[var(--text-muted)]">
              {t('footer.hoursDefault', {
                open: storeStatus.openTime,
                close: storeStatus.closeTime
              })}
            </p>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              {selectedBranch
                ? t('footer.branchScheduleLine', {
                    commune: selectedBranch.commune || selectedBranch.name,
                    schedule: selectedBranch.scheduleText
                  })
                : t('footer.hoursLiveHint')}
            </p>
          </div>

          {/* Column 3: Quick Links */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-[var(--text-main)]">
              {t('footer.quickLinksTitle')}
            </h3>
            <ul className="space-y-1.5 text-sm">
              {[
                { href: '/', label: t('nav.menuCatalog') },
                { href: '/locales', label: t('nav.ourBranches') },
                { href: '/pedidos', label: t('nav.myOrders') },
                { href: '/faq', label: t('nav.faq') },
                { href: '/contacto', label: t('nav.contactUs') }
              ].map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="inline-flex min-h-[36px] items-center text-[var(--text-muted)] transition-colors hover:text-[var(--color-primary-text)]"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 4: Community & Support */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-[var(--text-main)]">
              {t('footer.communityTitle')}
            </h3>
            <ul className="space-y-1 text-sm">
              <li>
                <a
                  href="https://www.instagram.com/sushirollsandrolls?bqrl=bGt4ZmxkbThzaDBm"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram"
                  className="inline-flex min-h-[36px] items-center gap-2 font-medium text-[var(--text-muted)] transition-colors hover:text-[#D62976] dark:hover:text-[#F56091]"
                >
                  <InstagramIcon variant="brand" className="h-[18px] w-[18px] shrink-0" />
                  <span>Instagram</span>
                </a>
              </li>

              <li>
                {whatsappConsultHref ? (
                  <a
                    href={whatsappConsultHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('locales.whatsappBranch')}
                    className="inline-flex min-h-[36px] items-center gap-2 font-medium text-[var(--text-muted)] transition-colors hover:text-[#15803D] dark:hover:text-[#25D366]"
                  >
                    <WhatsAppIcon variant="brand" className="h-[18px] w-[18px] shrink-0" />
                    <span>WhatsApp</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={openBranchModal}
                    aria-label={t('locales.whatsappBranch')}
                    className="inline-flex min-h-[36px] items-center gap-2 font-medium text-[var(--text-muted)] transition-colors hover:text-[#15803D] dark:hover:text-[#25D366]"
                  >
                    <WhatsAppIcon variant="brand" className="h-[18px] w-[18px] shrink-0" />
                    <span>WhatsApp</span>
                  </button>
                )}
              </li>
            </ul>
          </div>
        </div>

        {/* Payment Trust Bar */}
        <div className="mt-8 flex flex-col gap-4 border-t border-[var(--border-color)] pt-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)]">
              <CreditCard className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
              <span>{t('footer.paymentMethodsLabel')}:</span>
            </span>

            {PAYMENT_BADGES.map((badge) => (
              <span
                key={badge.alt}
                className="inline-flex h-8 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-white px-2.5"
              >
                <img
                  src={badge.src}
                  alt={badge.alt}
                  className="h-4 w-auto max-w-[68px] object-contain"
                />
              </span>
            ))}

            <span className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-2.5 text-xs font-medium text-[var(--text-main)]">
              <CreditCard className="h-3.5 w-3.5 text-[var(--color-primary-text)]" aria-hidden="true" />
              <span>{t('footer.creditDebit')}</span>
            </span>

            <span className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-2.5 text-xs font-medium text-[var(--text-main)]">
              <Landmark className="h-3.5 w-3.5 text-[var(--color-secondary-text)]" aria-hidden="true" />
              <span>{t('footer.bankTransfer')}</span>
            </span>
          </div>

          <div
            title={t('footer.sslSealTitle')}
            className="inline-flex w-fit items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-success-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--color-success)]"
          >
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('footer.sslSeal')}</span>
          </div>
        </div>

        {/* Bottom Legal Bar */}
        <div className="mt-6 flex flex-col gap-3 border-t border-[var(--border-color)] pt-5 pb-20 text-xs text-[var(--text-muted)] sm:flex-row sm:items-center sm:justify-between sm:pb-16">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p>
              &copy; {new Date().getFullYear()} {tenant.legalName || tenant.name} &middot;{' '}
              {t('footer.allRightsReserved')}
            </p>
            <span aria-hidden="true">&middot;</span>
            <Link
              href="/admin/login"
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] px-1 text-xs text-[var(--text-muted)] underline-offset-2 transition-colors hover:text-[var(--text-main)] hover:underline"
            >
              {t('footer.branchPortalAccess')}
            </Link>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenPolicies()}
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] px-2.5 font-semibold text-[var(--text-main)] underline-offset-2 hover:text-[var(--color-primary-text)] hover:underline"
            >
              {t('footer.legalPolicies')}
            </button>

            <button
              type="button"
              onClick={triggerOpenCookieSettings}
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 font-semibold text-[var(--text-main)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)]"
            >
              {t('footer.configureCookies')}
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
