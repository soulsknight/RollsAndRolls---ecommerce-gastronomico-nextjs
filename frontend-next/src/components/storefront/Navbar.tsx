'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ClipboardList,
  MapPin,
  Menu,
  ShoppingBag,
  Store,
  User,
  X
} from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useBranchLocation } from '@/components/providers/BranchLocationProvider';
import { useCart } from '@/components/providers/CartProvider';
import { useI18n } from '@/components/providers/I18nProvider';

export interface NavbarProps {
  onOpenMenu: () => void;
}

const FOCUS_RING_CLASS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--chrome-focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--chrome-bg)]';

export function Navbar({ onOpenMenu }: NavbarProps) {
  const pathname = usePathname();
  const { tenant, branding, branches, storeStatus } = useBootstrap();
  const {
    selectedBranch,
    deliveryMode,
    deliveryLocation,
    openBranchModal,
    showBranchPopover,
    dismissBranchPopover,
    isHydrated
  } = useBranchLocation();
  const { totalCount, estimatedSubtotal, openCart } = useCart();
  const { authenticated, user } = useAuth();
  const { t, formatCurrency } = useI18n();

  const [logoSrc, setLogoSrc] = useState(branding.logoUrl || '/assets/logo.png');
  const [badgePopping, setBadgePopping] = useState(false);
  const prevTotalCountRef = useRef(totalCount);

  useEffect(() => {
    setLogoSrc(branding.logoUrl || '/assets/logo.png');
  }, [branding.logoUrl]);

  useEffect(() => {
    if (totalCount > prevTotalCountRef.current) {
      setBadgePopping(true);
      const timer = window.setTimeout(() => setBadgePopping(false), 280);
      prevTotalCountRef.current = totalCount;
      return () => window.clearTimeout(timer);
    }
    prevTotalCountRef.current = totalCount;
    return undefined;
  }, [totalCount]);

  const isCheckoutPage = pathname === '/checkout';
  const branchDisplayName = selectedBranch?.commune || selectedBranch?.name || '';
  const isDelivery = deliveryMode === 'DELIVERY';
  const isBranchCurrentlyOpen = selectedBranch
    ? selectedBranch.isOpen !== false && !storeStatus.isManuallyPaused && storeStatus.isOpen
    : !storeStatus.isManuallyPaused && storeStatus.isOpen;

  const unifiedModeLabel = (() => {
    if (!selectedBranch) {
      return null;
    }
    return isDelivery ? t('nav.deliveryLabel') : t('nav.pickupLabel');
  })();

  const formattedAddress = (() => {
    if (!isDelivery || !deliveryLocation?.streetAndNumber) {
      return null;
    }
    return deliveryLocation.label
      ? `${deliveryLocation.label}: ${deliveryLocation.streetAndNumber}`
      : deliveryLocation.streetAndNumber;
  })();

  const secondaryLocationLine = (() => {
    if (!selectedBranch) {
      return null;
    }
    if (isDelivery) {
      if (formattedAddress) {
        return formattedAddress;
      }
      if (!isCheckoutPage) {
        return t('nav.enterAddress');
      }
      return null;
    }
    return null;
  })();

  const statusLabel = isBranchCurrentlyOpen ? t('common.open') : t('common.closed');

  const unifiedPillTitle = selectedBranch
    ? `${unifiedModeLabel} · ${branchDisplayName} (${statusLabel})${
        deliveryLocation?.streetAndNumber ? ` · ${deliveryLocation.streetAndNumber}` : ''
      }`
    : t('nav.branchPillTitle');

  const showPopover = isHydrated && showBranchPopover && !selectedBranch && branches.length > 0;
  const userInitial = authenticated && user?.firstName ? user.firstName.charAt(0).toUpperCase() : null;
  const hasItems = totalCount > 0;

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[var(--chrome-bg-alpha)] text-white shadow-[0_4px_20px_rgba(0,0,0,0.35)] backdrop-blur-md">
      <nav
        aria-label={t('nav.mainNavAriaLabel')}
        className="mx-auto flex max-w-[var(--container-max)] flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-3 py-1.5 sm:min-h-[64px] sm:flex-nowrap sm:gap-x-4 sm:px-6 sm:py-2"
      >
        {/* Left: Minimalist Menu/Back Trigger + Brand Identity */}
        <div className="order-1 flex min-w-0 items-center gap-1.5 sm:gap-2">
          {isCheckoutPage ? (
            <Link
              href="/"
              aria-label={t('nav.backToMenu')}
              title={t('nav.backToMenu')}
              className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-md)] text-white/90 transition-colors hover:bg-white/10 hover:text-white ${FOCUS_RING_CLASS}`}
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </Link>
          ) : (
            <button
              id="btn-open-menu"
              type="button"
              onClick={onOpenMenu}
              aria-label={t('nav.openMenu')}
              className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-md)] text-white/90 transition-colors hover:bg-white/10 hover:text-white ${FOCUS_RING_CLASS}`}
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
          )}

          <Link
            href="/"
            className={`flex min-h-[44px] min-w-0 items-center gap-2 rounded-[var(--radius-md)] py-0.5 pr-1.5 transition-opacity hover:opacity-90 ${FOCUS_RING_CLASS}`}
          >
            <Image
              src={logoSrc}
              alt={tenant.name}
              width={40}
              height={40}
              priority
              onError={() => {
                if (logoSrc !== '/assets/logo.png') {
                  setLogoSrc('/assets/logo.png');
                }
              }}
              className="h-10 w-10 shrink-0 rounded-full object-contain"
            />
            <span className="max-w-[145px] truncate font-[var(--font-heading)] text-sm font-extrabold tracking-tight text-white sm:max-w-[190px] sm:text-base">
              {tenant.name}
            </span>
          </Link>
        </div>

        {/* Center (Desktop) / Row 2 (Mobile): Unified Fulfillment, Branch & Status Selector */}
        <div className="order-3 flex w-full min-w-0 basis-full items-center pb-0.5 sm:order-2 sm:w-auto sm:flex-1 sm:basis-auto sm:justify-center sm:pb-0">
          <div
            id="branch-picker-anchor"
            className="relative w-full min-w-0 sm:w-auto sm:max-w-[390px] lg:max-w-[430px]"
          >
            <button
              id="btn-open-branch-picker"
              type="button"
              onClick={openBranchModal}
              title={unifiedPillTitle}
              className={`inline-flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-[var(--radius-md)] border px-3 py-1.5 text-left text-xs transition-colors sm:w-auto sm:max-w-full ${FOCUS_RING_CLASS} ${
                selectedBranch
                  ? 'border-white/15 bg-white/[0.07] text-white hover:border-white/30 hover:bg-white/[0.12]'
                  : 'border-[var(--hero-warning-border)] bg-[var(--hero-warning-bg)] text-[var(--hero-warning-text)] hover:bg-white/10'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                {!selectedBranch ? (
                  <Store
                    className="h-4 w-4 shrink-0 text-[var(--hero-warning-text)]"
                    aria-hidden="true"
                  />
                ) : isDelivery ? (
                  <MapPin
                    className="h-4 w-4 shrink-0 text-[var(--chrome-accent-pin)]"
                    aria-hidden="true"
                  />
                ) : (
                  <Store
                    className="h-4 w-4 shrink-0 text-white/85"
                    aria-hidden="true"
                  />
                )}

                {selectedBranch ? (
                  <span className="flex min-w-0 flex-col">
                    <span className="flex min-w-0 items-center gap-1.5 leading-tight">
                      <span className="shrink-0 font-bold text-white">{unifiedModeLabel}</span>
                      <span className="shrink-0 text-white/40" aria-hidden="true">
                        ·
                      </span>
                      <span className="truncate font-semibold text-white/85">
                        {branchDisplayName}
                      </span>
                      <span
                        className="inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none tracking-wide"
                        style={
                          isBranchCurrentlyOpen
                            ? {
                                color: 'var(--hero-status-open)',
                                backgroundColor: 'var(--hero-status-open-bg)',
                                borderColor: 'var(--hero-status-open-border)'
                              }
                            : {
                                color: 'var(--hero-status-closed)',
                                backgroundColor: 'var(--hero-status-closed-bg)',
                                borderColor: 'var(--hero-status-closed-border)'
                              }
                        }
                      >
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: isBranchCurrentlyOpen
                              ? 'var(--hero-status-open)'
                              : 'var(--hero-status-closed)'
                          }}
                        />
                        {statusLabel}
                      </span>
                    </span>

                    {secondaryLocationLine && (
                      <span className="mt-0.5 truncate text-[11px] font-medium leading-tight text-white/75">
                        {secondaryLocationLine}
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="truncate font-semibold">{t('nav.chooseBranch')}</span>
                )}
              </span>

              <ChevronDown
                className="h-3.5 w-3.5 shrink-0 text-white/65"
                aria-hidden="true"
              />
            </button>

            {showPopover && (
              <div
                id="branch-picker-popover"
                role="status"
                aria-live="polite"
                style={{
                  backgroundColor: 'var(--branch-popover-bg)',
                  borderColor: 'var(--branch-popover-border)',
                  color: 'var(--branch-popover-text)',
                  boxShadow: 'var(--branch-popover-shadow)'
                }}
                className="absolute left-0 top-[calc(100%+8px)] z-50 flex w-[min(290px,calc(100vw-24px))] items-center justify-between gap-2 rounded-[var(--radius-md)] border p-2.5 sm:left-1/2 sm:-translate-x-1/2"
              >
                <button
                  type="button"
                  onClick={openBranchModal}
                  className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-sm)] text-left text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span
                    style={{
                      backgroundColor: 'var(--branch-popover-badge-bg)',
                      color: 'var(--branch-popover-badge-fg)',
                      borderColor: 'var(--branch-popover-badge-border)'
                    }}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="leading-snug">{t('nav.selectBranchPopover')}</span>
                </button>

                <button
                  type="button"
                  onClick={dismissBranchPopover}
                  aria-label={t('nav.dismissNotice')}
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--branch-popover-close-fg)] hover:bg-[var(--branch-popover-close-hover-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Clean Desktop Links + Highlighted Cart CTA with Persistent Desktop Subtotal */}
        <div className="order-2 flex shrink-0 items-center gap-1 sm:order-3 sm:gap-2">
          <Link
            href="/pedidos"
            className={`hidden min-h-[44px] items-center gap-1.5 rounded-[var(--radius-md)] px-3 text-xs font-semibold transition-colors md:inline-flex ${FOCUS_RING_CLASS} ${
              pathname === '/pedidos'
                ? 'bg-white/15 text-white'
                : 'text-white/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('nav.myOrders')}</span>
          </Link>

          <Link
            href="/perfil"
            className={`hidden min-h-[44px] max-w-[150px] items-center gap-2 rounded-[var(--radius-md)] px-2.5 text-xs font-semibold transition-colors md:inline-flex ${FOCUS_RING_CLASS} ${
              pathname === '/perfil'
                ? 'bg-white/15 text-white'
                : 'text-white/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            {userInitial ? (
              <span
                aria-hidden="true"
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/15 text-[11px] font-bold text-white ring-1 ring-white/25"
              >
                {userInitial}
              </span>
            ) : (
              <User className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">
              {authenticated && user ? user.firstName : t('nav.profileTitle')}
            </span>
          </Link>

          {!isCheckoutPage && (
            <button
              id="btn-open-cart"
              type="button"
              onClick={openCart}
              aria-label={`${t('nav.openCart')} — ${t('nav.cartCountLabel', { count: totalCount })}${
                hasItems && estimatedSubtotal > 0 ? ` (${formatCurrency(estimatedSubtotal)})` : ''
              }`}
              className={`relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] px-3 text-xs font-bold transition-colors duration-200 ease-out motion-reduce:transition-none ${FOCUS_RING_CLASS} ${
                hasItems
                  ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] hover:bg-[var(--color-primary-hover)]'
                  : 'border border-white/15 bg-white/[0.07] text-white hover:border-white/35 hover:bg-white/[0.12]'
              }`}
            >
              <ShoppingBag className="h-5 w-5 shrink-0" aria-hidden="true" />

              {hasItems && estimatedSubtotal > 0 && (
                <span className="hidden whitespace-nowrap font-bold tabular-nums sm:inline">
                  {formatCurrency(estimatedSubtotal)}
                </span>
              )}

              <span
                data-testid="cart-badge"
                className={
                  hasItems
                    ? `absolute -right-1.5 -top-1.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--color-primary-foreground)] px-1.5 text-[11px] font-extrabold leading-none text-[var(--color-primary)] tabular-nums shadow-sm ring-2 ring-[var(--chrome-bg)] motion-reduce:animate-none ${
                        badgePopping ? 'animate-[cart-badge-pop_260ms_ease-out]' : ''
                      }`
                    : 'sr-only'
                }
              >
                {totalCount}
              </span>
            </button>
          )}
        </div>
      </nav>
    </header>
  );
}
