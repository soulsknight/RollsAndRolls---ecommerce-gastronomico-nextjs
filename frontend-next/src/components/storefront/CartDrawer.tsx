'use client';

import { useEffect, useId, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  MapPin,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  X
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useBranchLocation } from '@/components/providers/BranchLocationProvider';
import { useCart } from '@/components/providers/CartProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import type { ProductDto, SelectedOptionRef } from '@/types/api';

export function CartDrawer() {
  const router = useRouter();
  const titleId = useId();
  const { storeStatus, branches } = useBootstrap();
  const { selectedBranch, selectedBranchId, deliveryMode, openBranchModal } = useBranchLocation();
  const {
    items,
    totalCount,
    estimatedSubtotal,
    catalogOptions,
    isCatalogLoaded,
    isCartOpen,
    closeCart,
    updateQuantity,
    removeItem,
    clearCart,
    resolveItemSummary,
    ensureCatalogLoaded
  } = useCart();
  const { t, formatCurrency } = useI18n();

  const drawerRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  const optionNameLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const opt of [
      ...(catalogOptions?.proteins || []),
      ...(catalogOptions?.wrappings || []),
      ...(catalogOptions?.addons || [])
    ]) {
      map.set(opt.id, opt.name);
    }
    return map;
  }, [catalogOptions]);

  const resolveOptionRefs = (
    refs: Array<SelectedOptionRef | string> | undefined,
    product: ProductDto | null
  ): string[] => {
    if (!refs || refs.length === 0) {
      return [];
    }
    const localMap = new Map(optionNameLookup);
    for (const opt of [
      ...(product?.optionsJson?.fillings || []),
      ...(product?.optionsJson?.addons || [])
    ]) {
      localMap.set(opt.id, opt.name);
    }
    return refs
      .map((ref) => {
        if (typeof ref === 'string') {
          return localMap.get(ref) || ref;
        }
        return ref.name || localMap.get(ref.id) || ref.id;
      })
      .filter(Boolean);
  };

  useEffect(() => {
    if (isCartOpen && !isCatalogLoaded) {
      void ensureCatalogLoaded(selectedBranchId);
    }
  }, [ensureCatalogLoaded, isCartOpen, isCatalogLoaded, selectedBranchId]);

  useEffect(() => {
    if (!isCartOpen) {
      return;
    }

    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 20);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeCart();
        return;
      }

      if (event.key === 'Tab' && drawerRef.current) {
        const focusable = drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) {
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      const fallbackTrigger = document.getElementById('btn-open-cart');
      if (lastFocusedRef.current && document.body.contains(lastFocusedRef.current)) {
        lastFocusedRef.current.focus();
      } else {
        fallbackTrigger?.focus();
      }
    };
  }, [closeCart, isCartOpen]);

  if (!isCartOpen) {
    return null;
  }

  const isStoreClosed = !storeStatus.isOpen;
  const isBranchClosed = Boolean(selectedBranch && !selectedBranch.isOpen);
  const isBranchMissing = branches.length > 0 && !selectedBranchId;
  const isCheckoutDisabled = items.length === 0 || isStoreClosed || isBranchClosed || isBranchMissing;

  const handleCheckout = () => {
    if (isCheckoutDisabled) {
      return;
    }
    closeCart();
    router.push('/checkout');
  };

  return (
    <div className="fixed inset-0 z-[70]">
      <div
        aria-hidden="true"
        onClick={closeCart}
        className="fixed inset-0 bg-black/60 backdrop-blur-xs"
      />

      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="fixed inset-y-0 right-0 z-[75] flex h-dvh w-[min(92vw,420px)] max-w-full flex-col border-l border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-color)] px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <ShoppingBag className="h-5 w-5 shrink-0 text-[var(--color-primary-text)]" aria-hidden="true" />
            <h2 id={titleId} className="truncate text-base font-extrabold">
              {t('cart.title')}
            </h2>
            <span className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-full bg-[var(--bg-elevated)] px-1.5 text-xs font-bold text-[var(--text-main)]">
              {totalCount}
            </span>
          </div>

          <div className="flex items-center gap-1">
            {items.length > 0 && (
              <button
                type="button"
                onClick={clearCart}
                className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] px-2 text-xs font-semibold text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--color-danger)]"
              >
                {t('cart.clearCart')}
              </button>
            )}
            <button
              ref={closeBtnRef}
              type="button"
              onClick={closeCart}
              aria-label={t('common.close')}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 py-10 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--text-muted)]">
                <ShoppingBag className="h-8 w-8" aria-hidden="true" />
              </div>
              <h3 className="text-base font-bold text-[var(--text-main)]">
                {t('cart.emptyTitle')}
              </h3>
              <p className="max-w-xs text-xs leading-relaxed text-[var(--text-muted)]">
                {t('cart.emptyDesc')}
              </p>
              <button
                type="button"
                onClick={() => {
                  closeCart();
                  router.push('/');
                }}
                className="mt-1 inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] hover:bg-[var(--color-primary-hover)]"
              >
                {t('cart.browseMenu')}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item, index) => {
                const summary = resolveItemSummary(item);
                const fillingNames = resolveOptionRefs(item.selectedFillings, summary.product);
                const addonNames = resolveOptionRefs(item.selectedAddons, summary.product);
                const isUnavailable = Boolean(summary.product && !summary.product.isAvailable);

                return (
                  <article
                    key={`${item.productId}-${index}`}
                    className="space-y-2.5 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] p-3"
                  >
                    {/* Top Row */}
                    <div className="flex items-start gap-3">
                      <img
                        src={summary.imageUrl}
                        alt={summary.productName}
                        onError={(e) => {
                          const target = e.currentTarget;
                          if (!target.src.endsWith('/assets/logo.png')) {
                            target.src = '/assets/logo.png';
                          }
                        }}
                        className="h-12 w-12 shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-color)] object-cover"
                      />

                      <div className="min-w-0 flex-1">
                        <h3 className="break-words text-sm font-bold leading-snug text-[var(--text-main)]">
                          {summary.productName}
                        </h3>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                          {formatCurrency(summary.unitPrice)}
                        </p>
                        {isUnavailable && (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-[var(--radius-full)] bg-[var(--color-danger-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-danger)]">
                            {t('cart.unavailableItemBadge')}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => removeItem(index)}
                        aria-label={t('cart.removeItem')}
                        className="-mr-1.5 -mt-1.5 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--color-danger)]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    {/* Declarative Customization Breakdown */}
                    {(Boolean(item.selectedModifiers?.length) ||
                      Boolean(item.rollBreakdown?.length) ||
                      Boolean(item.includedExtras?.length) ||
                      fillingNames.length > 0 ||
                      addonNames.length > 0 ||
                      Boolean(item.notes?.trim())) && (
                      <div className="space-y-1 text-xs leading-relaxed text-[var(--text-muted)]">
                        {item.selectedModifiers?.map((mod, mIdx) => (
                          <p key={`${mod.groupId}-${mod.optionId}-${mIdx}`}>
                            <span className="font-semibold text-[var(--text-main)]">
                              {mod.groupName}:
                            </span>{' '}
                            {mod.optionName}
                            {mod.priceDelta > 0 ? ` (+${formatCurrency(mod.priceDelta)})` : ''}
                          </p>
                        ))}

                        {item.rollBreakdown?.map((roll, rIdx) => (
                          <p key={`${roll.groupId}-${roll.rollIndex}-${rIdx}`}>
                            <span className="font-semibold text-[var(--text-main)]">
                              {roll.shortLabel ||
                                roll.groupLabel ||
                                t('catalog.rollLabel', { index: roll.rollIndex })}
                              :
                            </span>{' '}
                            {[roll.wrapping, roll.protein].filter(Boolean).join(' · ')}
                          </p>
                        ))}

                        {item.includedExtras && item.includedExtras.length > 0 && (
                          <p>
                            <span className="font-semibold text-[var(--text-main)]">
                              {t('cart.includedPrefix')}:
                            </span>{' '}
                            {item.includedExtras.map((extra) => extra.name).join(', ')}
                          </p>
                        )}

                        {fillingNames.length > 0 && (
                          <p>
                            <span className="font-semibold text-[var(--text-main)]">
                              {item.rollBreakdown?.length
                                ? t('cart.upgradePrefix')
                                : t('cart.selectionPrefix')}
                              :
                            </span>{' '}
                            {fillingNames.join(', ')}
                          </p>
                        )}

                        {addonNames.length > 0 && (
                          <p>
                            <span className="font-semibold text-[var(--text-main)]">
                              {t('cart.addonsPrefix')}:
                            </span>{' '}
                            {addonNames.join(', ')}
                          </p>
                        )}

                        {item.notes?.trim() && (
                          <p className="font-medium text-[var(--color-primary-text)]">
                            {t('cart.notesPrefix')}: {item.notes.trim()}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Bottom Row: Stepper & Line Total */}
                    <div className="flex items-center justify-between gap-2 border-t border-dashed border-[var(--border-color)] pt-2">
                      <div className="inline-flex items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)]">
                        <button
                          type="button"
                          onClick={() => updateQuantity(index, item.quantity - 1)}
                          aria-label={t('cart.decreaseQty')}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                        >
                          <Minus className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <span className="min-w-[28px] text-center text-sm font-bold">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQuantity(index, item.quantity + 1)}
                          aria-label={t('cart.increaseQty')}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      <span className="text-sm font-extrabold text-[var(--color-primary-text)]">
                        {formatCurrency(summary.lineTotal)}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="space-y-3 border-t border-[var(--border-color)] bg-[var(--bg-surface)] p-4 sm:px-5">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('cart.deliveryEstimateLabel')}</span>
            <span>
              {deliveryMode === 'PICKUP'
                ? t('checkout.pickupFreeBadge')
                : t('cart.deliveryFeeHint')}
            </span>
          </div>

          <div className="flex items-center justify-between text-base font-extrabold">
            <span>{t('cart.subtotal')}</span>
            <span>{formatCurrency(estimatedSubtotal)}</span>
          </div>

          {isStoreClosed && (
            <div className="flex items-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-danger-bg)] px-3 py-2 text-xs font-semibold text-[var(--color-danger)]">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('cart.storeClosedNotice')}</span>
            </div>
          )}

          {!isStoreClosed && isBranchClosed && (
            <div className="flex items-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-warning-bg)] px-3 py-2 text-xs font-semibold text-[var(--color-warning)]">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('cart.branchClosedNotice')}</span>
            </div>
          )}

          {!isStoreClosed && !isBranchClosed && isBranchMissing && (
            <div className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] bg-[var(--color-warning-bg)] px-3 py-2 text-xs font-semibold text-[var(--color-warning)]">
              <span className="flex items-center gap-1.5">
                <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('cart.selectBranchNotice')}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  closeCart();
                  openBranchModal();
                }}
                className="inline-flex min-h-[36px] shrink-0 items-center rounded-[var(--radius-sm)] bg-[var(--bg-surface)] px-2.5 text-xs font-bold text-[var(--text-main)] underline-offset-2 hover:underline"
              >
                {t('nav.chooseBranch')}
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={isCheckoutDisabled}
            onClick={handleCheckout}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-4 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55"
          >
            <span>
              {isStoreClosed
                ? t('cart.storeClosedNotice')
                : isBranchClosed
                  ? t('cart.branchClosedNotice')
                  : t('cart.checkoutCtaWithPrice', {
                      price: formatCurrency(estimatedSubtotal)
                    })}
            </span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </aside>
    </div>
  );
}
