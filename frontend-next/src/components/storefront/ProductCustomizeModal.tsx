'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Flame,
  MessageSquareText,
  Minus,
  Plus,
  UtensilsCrossed,
  X
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useCart } from '@/components/providers/CartProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import type {
  CartItem,
  CatalogOptionsDto,
  ModifierGroupDto,
  ModifierOptionDto,
  ProductDto
} from '@/types/api';
import {
  ModifierGroupsPanel,
  buildSelectedModifierPayload,
  validateModifierSelections
} from './ModifierGroupsPanel';
import { RollBuilderPanel, type RollBuilderOutput } from './RollBuilderPanel';

export interface ProductCustomizeModalProps {
  product: ProductDto | null;
  catalogOptions: CatalogOptionsDto | null;
  customBuilderEnabled: boolean;
  onClose: () => void;
}

const EMPTY_ROLL_OUTPUT: RollBuilderOutput = {
  rollBreakdown: [],
  includedExtras: [],
  selectedFillings: [],
  selectedAddons: [],
  extraDelta: 0
};

export function ProductCustomizeModal({
  product,
  catalogOptions,
  customBuilderEnabled,
  onClose
}: ProductCustomizeModalProps) {
  const router = useRouter();
  const titleId = useId();
  const notesId = useId();
  const { enabledModules } = useBootstrap();
  const { addItem } = useCart();
  const { t, formatCurrency } = useI18n();

  const [modifierSelections, setModifierSelections] = useState<Record<string, string[]>>({});
  const [modifierErrors, setModifierErrors] = useState<Record<string, string>>({});
  const [rollOutput, setRollOutput] = useState<RollBuilderOutput>(EMPTY_ROLL_OUTPUT);
  const [notes, setNotes] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [imgError, setImgError] = useState(false);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const activeProductIdRef = useRef<string | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const customBuilderActive =
    enabledModules.customBuilder !== false && customBuilderEnabled !== false;

  useEffect(() => {
    const nextId = product?.id ?? null;
    if (activeProductIdRef.current !== nextId) {
      activeProductIdRef.current = nextId;
      setModifierSelections({});
      setModifierErrors({});
      setRollOutput(EMPTY_ROLL_OUTPUT);
      setNotes('');
      setQuantity(1);
      setImgError(false);
    }
  }, [product?.id]);

  useEffect(() => {
    if (!product) {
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
        onCloseRef.current();
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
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
      if (lastFocusedRef.current && document.body.contains(lastFocusedRef.current)) {
        lastFocusedRef.current.focus();
      }
    };
  }, [product]);

  const handleRollOutputChange = useCallback((nextOutput: RollBuilderOutput) => {
    setRollOutput(nextOutput);
  }, []);

  const handleToggleModifierOption = useCallback(
    (group: ModifierGroupDto, option: ModifierOptionDto) => {
      if (option.isAvailable === false) {
        return;
      }

      const current = modifierSelections[group.id] ?? [];
      const isAlreadySelected = current.includes(option.id);

      if (group.selectionType === 'SINGLE') {
        const nextGroupSelection =
          isAlreadySelected && group.minSelect === 0 ? [] : [option.id];
        setModifierSelections((prev) => ({
          ...prev,
          [group.id]: nextGroupSelection
        }));
        setModifierErrors((errs) => {
          if (!(group.id in errs)) {
            return errs;
          }
          const nextErrs = { ...errs };
          delete nextErrs[group.id];
          return nextErrs;
        });
        return;
      }

      if (isAlreadySelected) {
        setModifierSelections((prev) => ({
          ...prev,
          [group.id]: (prev[group.id] ?? []).filter((id) => id !== option.id)
        }));
        setModifierErrors((errs) => {
          if (!(group.id in errs)) {
            return errs;
          }
          const nextErrs = { ...errs };
          delete nextErrs[group.id];
          return nextErrs;
        });
        return;
      }

      if (group.maxSelect >= 1 && current.length >= group.maxSelect) {
        setModifierErrors((errs) => ({
          ...errs,
          [group.id]: t('catalog.validationMaxExceeded', {
            max: group.maxSelect,
            group: group.name
          })
        }));
        return;
      }

      setModifierSelections((prev) => {
        const prevCurrent = prev[group.id] ?? [];
        if (
          prevCurrent.includes(option.id) ||
          (group.maxSelect >= 1 && prevCurrent.length >= group.maxSelect)
        ) {
          return prev;
        }
        return {
          ...prev,
          [group.id]: [...prevCurrent, option.id]
        };
      });
      setModifierErrors((errs) => {
        if (!(group.id in errs)) {
          return errs;
        }
        const nextErrs = { ...errs };
        delete nextErrs[group.id];
        return nextErrs;
      });
    },
    [modifierSelections, t]
  );

  const selectedModifiersPayload = useMemo(() => {
    if (!product?.modifierGroups?.length) {
      return [];
    }
    return buildSelectedModifierPayload(product.modifierGroups, modifierSelections);
  }, [modifierSelections, product?.modifierGroups]);

  const modifierDelta = useMemo(
    () =>
      selectedModifiersPayload.reduce((sum, item) => sum + (Number(item.priceDelta) || 0), 0),
    [selectedModifiersPayload]
  );

  if (!product) {
    return null;
  }

  const basePrice = Number(product.price) || 0;
  const oldPriceRaw = product.optionsJson?.oldPrice;
  const oldPrice =
    typeof oldPriceRaw === 'number' && oldPriceRaw > basePrice ? oldPriceRaw : null;
  const discountBadge =
    typeof product.optionsJson?.discountBadge === 'string' &&
    product.optionsJson.discountBadge.trim()
      ? product.optionsJson.discountBadge.trim()
      : null;

  const unitPrice = Math.max(0, basePrice + modifierDelta + rollOutput.extraDelta);
  const totalPrice = unitPrice * quantity;

  const handleSubmit = (goToCheckout: boolean) => {
    if (product.modifierGroups && product.modifierGroups.length > 0) {
      const validationErrors = validateModifierSelections(
        product.modifierGroups,
        modifierSelections,
        t
      );
      if (Object.keys(validationErrors).length > 0) {
        setModifierErrors(validationErrors);
        const firstInvalidId = Object.keys(validationErrors)[0];
        if (firstInvalidId) {
          const el = document.getElementById(`modifier-group-${firstInvalidId}`);
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        return;
      }
    }

    const trimmedNotes = notes.trim().slice(0, 250);
    const cartItem: CartItem = {
      productId: product.id,
      quantity,
      ...(selectedModifiersPayload.length > 0
        ? { selectedModifiers: selectedModifiersPayload }
        : {}),
      ...(rollOutput.rollBreakdown.length > 0
        ? { rollBreakdown: rollOutput.rollBreakdown }
        : {}),
      ...(rollOutput.includedExtras.length > 0
        ? { includedExtras: rollOutput.includedExtras }
        : {}),
      ...(rollOutput.selectedFillings.length > 0
        ? { selectedFillings: rollOutput.selectedFillings }
        : {}),
      ...(rollOutput.selectedAddons.length > 0
        ? { selectedAddons: rollOutput.selectedAddons }
        : {}),
      ...(trimmedNotes ? { notes: trimmedNotes } : {})
    };

    if (goToCheckout) {
      addItem(cartItem);
      onClose();
      router.push('/checkout');
    } else {
      addItem(cartItem, t('catalog.addedToast'));
      onClose();
    }
  };

  const hasValidImage = Boolean(product.imageUrl?.trim()) && !imgError;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)] sm:rounded-[var(--radius-xl)]"
      >
        {/* Top Hero Image & Floating Close Button */}
        <div className="relative h-44 w-full shrink-0 overflow-hidden bg-[var(--bg-elevated)] sm:h-52">
          {hasValidImage ? (
            <img
              src={product.imageUrl}
              alt={product.name}
              onError={() => setImgError(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[var(--bg-elevated)] text-[var(--text-muted)]">
              <UtensilsCrossed className="h-10 w-10 opacity-60" aria-hidden="true" />
            </div>
          )}

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/25"
          />

          {discountBadge && (
            <span className="absolute left-3.5 top-3.5 inline-flex items-center gap-1 rounded-[var(--radius-full)] bg-[var(--color-primary)] px-3 py-1 text-xs font-extrabold text-[var(--color-primary-foreground)] shadow-sm">
              <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{discountBadge}</span>
            </span>
          )}

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={t('catalog.closeModal')}
            className="absolute right-3 top-3 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-white/25 bg-black/60 text-white backdrop-blur-xs transition-colors hover:bg-black/80"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>

          <div className="absolute inset-x-0 bottom-0 p-4 text-white">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h2
                id={titleId}
                className="min-w-0 flex-1 text-lg font-extrabold leading-tight sm:text-xl"
              >
                {product.name}
              </h2>
              <div className="flex shrink-0 items-baseline gap-2">
                {oldPrice && (
                  <span className="text-xs font-semibold text-white/75 line-through">
                    {formatCurrency(oldPrice)}
                  </span>
                )}
                <span className="text-lg font-extrabold text-white sm:text-xl">
                  {formatCurrency(basePrice)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {product.description && (
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              {product.description}
            </p>
          )}

          {/* Module 4 Dynamic N:M Modifier Groups */}
          {product.modifierGroups && product.modifierGroups.length > 0 && (
            <ModifierGroupsPanel
              modifierGroups={product.modifierGroups}
              selections={modifierSelections}
              errors={modifierErrors}
              onToggleOption={handleToggleModifierOption}
            />
          )}

          {/* Optional CustomBuilder / RollBuilder */}
          <RollBuilderPanel
            product={product}
            catalogOptions={catalogOptions}
            customBuilderActive={customBuilderActive}
            onChange={handleRollOutputChange}
          />

          {/* Kitchen Notes (Always available) */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={notesId}
                className="flex items-center gap-2 text-sm font-extrabold text-[var(--text-main)]"
              >
                <MessageSquareText
                  className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]"
                  aria-hidden="true"
                />
                <span>{t('catalog.notesOptionalTitle')}</span>
              </label>
              <span className="inline-flex items-center rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--text-muted)]">
                {t('common.optional')}
              </span>
            </div>

            <textarea
              id={notesId}
              rows={2}
              maxLength={250}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('catalog.notesPlaceholder')}
              className="w-full resize-none rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)]/60 px-3 py-2.5 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)] focus:outline-none"
            />
            <div className="text-right text-[11px] text-[var(--text-muted)]">
              {notes.length}/250
            </div>
          </section>
        </div>

        {/* Sticky Footer: Quantity Stepper + Dual Submit CTAs */}
        <div className="shrink-0 space-y-3 border-t border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-3.5 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-muted)]">
              {t('catalog.quantity')}
            </span>

            <div className="inline-flex items-center rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)]">
              <button
                type="button"
                disabled={quantity <= 1}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                aria-label={t('catalog.decreaseQty')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-main)] transition-colors hover:bg-[var(--bg-surface)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="min-w-[36px] text-center text-sm font-extrabold text-[var(--text-main)]">
                {quantity}
              </span>
              <button
                type="button"
                disabled={quantity >= 30}
                onClick={() => setQuantity((q) => Math.min(30, q + 1))}
                aria-label={t('catalog.increaseQty')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--color-primary-text)] transition-colors hover:bg-[var(--bg-surface)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => handleSubmit(false)}
              className="inline-flex min-h-[46px] w-full items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 text-center text-xs font-extrabold text-[var(--text-main)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)] sm:text-sm"
            >
              {t('catalog.addAnotherBtn')}
            </button>

            <button
              type="button"
              onClick={() => handleSubmit(true)}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-4 text-center text-xs font-extrabold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition-colors hover:bg-[var(--color-primary-hover)] sm:text-sm"
            >
              <span>
                {t('catalog.goToPayWithPrice', { price: formatCurrency(totalPrice) })}
              </span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
