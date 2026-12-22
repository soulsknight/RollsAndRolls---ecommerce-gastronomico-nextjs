'use client';

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent
} from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Bike,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Store,
  UtensilsCrossed,
  X,
  XCircle
} from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBranchLocation } from '@/components/providers/BranchLocationProvider';
import { useCart } from '@/components/providers/CartProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { flattenStoredModifiers } from '@/lib/print/thermalPrinter';
import { ordersApi } from '@/lib/api/orders';
import { paymentsApi } from '@/lib/api/payments';
import {
  getGuestOrderIdsParam,
  getGuestToken,
  getStoredGuestOrderIds,
  saveGuestOrderToken
} from '@/lib/guest-orders';
import type {
  OrderDto,
  OrderItemCustomizationsJson,
  OrderStatus,
  PaginationMeta,
  RollBreakdownEntry
} from '@/types/api';

type TrackerOrderDto = OrderDto & {
  hasDtePdf?: boolean;
  hasDteXml?: boolean;
};

type TrackerTab = 'current' | 'history';

const POLL_INTERVAL_MS = 12_000;
const REJECTED_MP_STATUSES = new Set(['rejected', 'cancelled', 'canceled', 'failed', 'expired']);

function buildActiveOrderStateKey(order: TrackerOrderDto | null): string {
  if (!order) {
    return 'none';
  }
  return `${order.id}:${order.orderStatus}:${order.paymentStatus}:${order.dteStatus}:${order.dteFolio ?? ''}`;
}

function getStepIndex(status: OrderStatus): number {
  switch (status) {
    case 'RECEIVED':
      return 1;
    case 'COOKING':
      return 2;
    case 'READY':
    case 'ON_WAY':
      return 3;
    case 'DELIVERED':
      return 4;
    default:
      return 0;
  }
}

function formatRollPieceLabel(entry: RollBreakdownEntry, shortLabel: string): string {
  const wrap = entry.wrapping?.trim() || '';
  const protein = entry.protein?.trim() || '';
  const upperShort = shortLabel.toUpperCase();
  const upperWrap = wrap.toUpperCase();

  const isWrapRedundant =
    Boolean(upperWrap) &&
    (upperShort.includes(upperWrap) ||
      (upperShort.includes('CRUJIENTE') && upperWrap.includes('PANKO')) ||
      (upperShort.includes('FRIO') && upperWrap.includes('NORI')));

  const parts = isWrapRedundant ? [protein] : [wrap, protein];
  return parts.filter(Boolean).join(' + ');
}

interface SummarizedCustomizations {
  modifiers: string[];
  rollBlocks: Array<{ title: string; detail: string }>;
  includedLine: string;
  fillingPrefix: 'upgrade' | 'selection';
  fillingLine: string;
  addonLine: string;
  notes: string;
}

function summarizeOrderItemCustomizations(
  cust: OrderItemCustomizationsJson | null,
  formatCurrency: (amount: number) => string
): SummarizedCustomizations {
  const modifiers = flattenStoredModifiers(cust?.selectedModifiers).map((mod) =>
    mod.priceDelta > 0
      ? `${mod.groupName}: ${mod.optionName} (+${formatCurrency(mod.priceDelta)})`
      : `${mod.groupName}: ${mod.optionName}`
  );

  const rollBlocks: Array<{ title: string; detail: string }> = [];
  const rawRolls = cust?.rollBreakdown || [];
  if (rawRolls.length > 0) {
    const grouped = new Map<string, { label: string; entries: RollBreakdownEntry[] }>();
    for (const entry of rawRolls) {
      const key = entry.groupId || entry.shortLabel || entry.groupLabel || 'ROLL';
      const label = entry.shortLabel || entry.groupLabel || 'Roll';
      const existing = grouped.get(key);
      if (existing) {
        existing.entries.push(entry);
      } else {
        grouped.set(key, { label, entries: [entry] });
      }
    }
    for (const group of grouped.values()) {
      const detail = group.entries
        .map((entry, idx) => {
          const piece = formatRollPieceLabel(entry, group.label);
          return `${entry.rollIndex || idx + 1}. ${piece}`;
        })
        .join(' | ');
      rollBlocks.push({
        title: `${group.entries.length}x ${group.label}`,
        detail
      });
    }
  }

  const includedLine = (cust?.includedExtras || [])
    .map((extra) => (extra.groupLabel ? `${extra.groupLabel}: ${extra.name}` : extra.name))
    .filter(Boolean)
    .join(', ');

  const hasRolls = rollBlocks.length > 0;
  const rawFillings = cust?.selectedFillings || [];
  const filteredFillings = hasRolls
    ? rawFillings.filter((f) => Number(f.price || 0) > 0)
    : rawFillings;
  const fillingLine = filteredFillings
    .map((f) => {
      const label = f.name || f.id;
      return Number(f.price || 0) > 0 ? `${label} (+${formatCurrency(Number(f.price))})` : label;
    })
    .filter(Boolean)
    .join(', ');

  const addonCounts = new Map<string, { name: string; price: number; count: number }>();
  for (const addon of cust?.selectedAddons || []) {
    const price = Number(addon.price || 0);
    const label = addon.name || addon.id;
    const key = `${addon.id}::${price}`;
    const existing = addonCounts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      addonCounts.set(key, { name: label, price, count: 1 });
    }
  }
  const addonLine = Array.from(addonCounts.values())
    .map((entry) => {
      const qtyPrefix = entry.count > 1 ? `${entry.count}x ` : '';
      const priceSuffix = entry.price > 0 ? ` (+${formatCurrency(entry.price)})` : '';
      return `${qtyPrefix}${entry.name}${priceSuffix}`;
    })
    .join(', ');

  return {
    modifiers,
    rollBlocks,
    includedLine,
    fillingPrefix: hasRolls ? 'upgrade' : 'selection',
    fillingLine,
    addonLine,
    notes: cust?.notes?.trim() || ''
  };
}

export function OrderTrackerView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { authenticated, isLoading: isAuthLoading } = useAuth();
  const { selectedBranchId } = useBranchLocation();
  const { clearCart, replaceItems, openCart } = useCart();
  const { t, formatCurrency, formatDate } = useI18n();
  const { showToast } = useToast();

  const currentTabBtnId = useId();
  const historyTabBtnId = useId();
  const currentPanelId = useId();
  const historyPanelId = useId();
  const lookupOrderIdInputId = useId();
  const lookupTokenInputId = useId();

  const [activeTab, setActiveTab] = useState<TrackerTab>(() =>
    searchParams.get('tab') === 'history' ? 'history' : 'current'
  );
  const [activeOrder, setActiveOrder] = useState<TrackerOrderDto | null>(null);
  const [lookedUpOrder, setLookedUpOrder] = useState<TrackerOrderDto | null>(null);
  const [historyOrders, setHistoryOrders] = useState<TrackerOrderDto[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isConfirmingPayment, setIsConfirmingPayment] = useState(false);
  const [repeatingOrderId, setRepeatingOrderId] = useState<string | null>(null);

  // Manual Lookup state
  const [lookupOrderId, setLookupOrderId] = useState('');
  const [lookupToken, setLookupToken] = useState('');
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const initRunRef = useRef(false);
  const lastStateKeyRef = useRef<string | null>(null);
  const prevAuthenticatedRef = useRef<boolean | null>(null);

  const fetchOrders = useCallback(async (page = 1, append = false) => {
    if (append) {
      setIsLoadingMore(true);
    }
    try {
      const res = await ordersApi.getMyOrders({
        ids: getGuestOrderIdsParam(),
        page,
        limit: 20
      });
      const nextActive = (res.activeOrder as TrackerOrderDto | null) ?? null;
      const nextOrders = (res.orders as TrackerOrderDto[] | undefined) ?? [];
      setActiveOrder(nextActive);
      lastStateKeyRef.current = buildActiveOrderStateKey(nextActive);
      setPagination(res.pagination ?? null);
      setCurrentPage(page);
      setHistoryOrders((prev) => (append ? [...prev, ...nextOrders] : nextOrders));
    } catch {
      // Preserve existing view on transient network error
    } finally {
      setIsInitialLoading(false);
      setIsLoadingMore(false);
    }
  }, []);

  // Mount & Payment Return handling (StrictMode-safe once-only ref)
  useEffect(() => {
    if (initRunRef.current) {
      return;
    }
    initRunRef.current = true;

    const tabParam = searchParams.get('tab');
    if (tabParam === 'history') {
      setActiveTab('history');
    }

    const orderIdParam = searchParams.get('orderId') || searchParams.get('external_reference');
    const targetOrderId = orderIdParam || getStoredGuestOrderIds()[0] || null;
    const urlGuestToken = searchParams.get('token') || searchParams.get('guestToken');
    const paymentId = searchParams.get('payment_id') || searchParams.get('collection_id');
    const mpOrderId = searchParams.get('order_id');
    const paymentParam = (
      searchParams.get('payment') ||
      searchParams.get('status') ||
      searchParams.get('collection_status') ||
      ''
    ).toLowerCase();

    if (targetOrderId && (orderIdParam || urlGuestToken)) {
      saveGuestOrderToken(targetOrderId, urlGuestToken || undefined);
    }

    const cleanPath = tabParam === 'history' ? '/pedidos?tab=history' : '/pedidos';

    void (async () => {
      if (paymentParam === 'success' || paymentParam === 'approved') {
        setIsConfirmingPayment(true);
        try {
          if (targetOrderId) {
            const tokenToUse = urlGuestToken || getGuestToken(targetOrderId) || undefined;
            const res = await paymentsApi.confirmMercadoPagoReturn(
              {
                orderId: targetOrderId,
                ...(paymentId ? { paymentId } : {}),
                ...(mpOrderId ? { mpOrderId } : {})
              },
              tokenToUse
            );

            if (res.confirmed === true) {
              clearCart();
              showToast(t('orders.paymentConfirmedToast'), 'success');
            } else if (REJECTED_MP_STATUSES.has((res.mpStatus || '').toLowerCase())) {
              showToast(t('orders.paymentRejectedToast'), 'error');
            } else {
              showToast(t('orders.paymentVerifyingToast'), 'info');
            }
          } else {
            showToast(t('orders.paymentVerifyingToast'), 'info');
          }
        } catch {
          showToast(t('orders.paymentVerifyingToast'), 'info');
        } finally {
          setIsConfirmingPayment(false);
          router.replace(cleanPath, { scroll: false });
        }
      } else if (paymentParam === 'pending') {
        showToast(t('orders.paymentPendingToast'), 'info');
        router.replace(cleanPath, { scroll: false });
      } else if (urlGuestToken) {
        router.replace(cleanPath, { scroll: false });
      }

      await fetchOrders(1, false);
    })();
  }, [clearCart, fetchOrders, router, searchParams, showToast, t]);

  // Refresh when authentication state changes after initial hydration
  useEffect(() => {
    if (isAuthLoading) {
      return;
    }
    if (prevAuthenticatedRef.current === null) {
      prevAuthenticatedRef.current = authenticated;
      return;
    }
    if (prevAuthenticatedRef.current !== authenticated) {
      prevAuthenticatedRef.current = authenticated;
      void fetchOrders(1, false);
    }
  }, [authenticated, fetchOrders, isAuthLoading]);

  // Live 12s polling (skips hidden tabs, polls immediately on visibility return)
  useEffect(() => {
    const pollActiveOrder = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      try {
        const res = await ordersApi.getMyOrders({
          ids: getGuestOrderIdsParam(),
          activeOnly: true
        });
        const nextActive = (res.activeOrder as TrackerOrderDto | null) ?? null;
        setActiveOrder(nextActive);
        const nextKey = buildActiveOrderStateKey(nextActive);
        if (lastStateKeyRef.current !== null && lastStateKeyRef.current !== nextKey) {
          lastStateKeyRef.current = nextKey;
          void fetchOrders(1, false);
        } else {
          lastStateKeyRef.current = nextKey;
        }
      } catch {
        // Ignore transient polling failures
      }
    };

    const intervalId = window.setInterval(() => {
      void pollActiveOrder();
    }, POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void pollActiveOrder();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fetchOrders]);

  const handleManualLookup = async (event: FormEvent) => {
    event.preventDefault();
    const cleanId = lookupOrderId.trim();
    const cleanToken = lookupToken.trim();
    if (!cleanId) {
      return;
    }
    setIsLookingUp(true);
    setLookupError(null);
    try {
      const res = await ordersApi.getOrderById(
        cleanId,
        cleanToken || getGuestToken(cleanId) || undefined
      );
      if (res.order) {
        if (cleanToken) {
          saveGuestOrderToken(res.order.id, cleanToken);
        }
        setLookedUpOrder(res.order as TrackerOrderDto);
        setActiveTab('current');
        void fetchOrders(1, false);
      }
    } catch {
      const msg = t('orders.lookupNotFound');
      setLookupError(msg);
      showToast(msg, 'error');
    } finally {
      setIsLookingUp(false);
    }
  };

  const handleRepeatOrder = async (order: TrackerOrderDto) => {
    setRepeatingOrderId(order.id);
    try {
      const res = await ordersApi.repeatOrder(order.id, {
        branchId: selectedBranchId ?? order.branchId ?? undefined,
        guestToken: getGuestToken(order.id)
      });
      if (res.cartItems && res.cartItems.length > 0) {
        replaceItems(res.cartItems);
        showToast(
          res.message || t('orders.repeatSuccessToast'),
          res.unavailableItems.length > 0 ? 'warning' : 'success'
        );
        openCart();
      } else {
        showToast(t('orders.repeatUnavailableError'), 'error');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setRepeatingOrderId(null);
    }
  };

  const displayedOrder = lookedUpOrder || activeOrder;

  const renderDteBar = (order: TrackerOrderDto) => {
    if (order.paymentStatus !== 'PAID') {
      return null;
    }
    const docLabel =
      order.dteType === 'FACTURA' ? t('orders.dteFacturaLabel') : t('orders.dteBoletaLabel');
    const isSandbox = order.dteEnvironment === 'sandbox';
    const hasDtePdf = Boolean(
      order.hasDtePdf ?? order.dtePdfStorageKey ?? (order.dteStatus === 'ISSUED' && order.dteFolio)
    );

    if (order.dteStatus === 'ISSUED' && order.dteFolio) {
      const pdfUrl = ordersApi.getOrderDtePdfUrl(order.id, getGuestToken(order.id));
      return (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <FileText
              className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]"
              aria-hidden="true"
            />
            <span className="font-bold text-[var(--text-main)]">{docLabel}</span>
            <span className="rounded-[var(--radius-full)] bg-[var(--color-success-bg)] px-2 py-0.5 font-semibold text-[var(--color-success)]">
              {t('orders.dteFolioLabel', { folio: order.dteFolio })}
            </span>
            {isSandbox && (
              <span className="rounded-[var(--radius-full)] bg-[var(--color-warning-bg)] px-2 py-0.5 font-semibold text-[var(--color-warning)]">
                {t('orders.dteSandboxBadge')}
              </span>
            )}
          </div>

          {hasDtePdf && (
            <a
              href={pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 font-bold text-[var(--color-primary-text)] hover:border-[var(--color-primary)]"
            >
              <span>{t('orders.dteViewPdf')}</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      );
    }

    if (order.dteStatus === 'FAILED') {
      return (
        <div className="flex items-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-warning-bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--color-warning)]">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {docLabel}: {t('orders.dteFailedNote')}
          </span>
        </div>
      );
    }

    if (order.dteStatus === 'PENDING') {
      return (
        <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs text-[var(--text-muted)]">
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('orders.dtePendingNote')}</span>
        </div>
      );
    }

    return null;
  };

  const renderOrderCard = (order: TrackerOrderDto) => {
    const snap = order.addressSnapshotJson || {};
    const stepIndex = getStepIndex(order.orderStatus);
    const isCancelled = order.orderStatus === 'CANCELLED';
    const isPendingPay = order.paymentStatus === 'PENDING';

    const steps = [
      { key: 'RECEIVED', label: t('orders.stepReceived'), Icon: Receipt },
      { key: 'COOKING', label: t('orders.stepCooking'), Icon: ChefHat },
      {
        key: order.deliveryType === 'PICKUP' ? 'READY' : 'ON_WAY',
        label: order.deliveryType === 'PICKUP' ? t('orders.stepReady') : t('orders.stepOnWay'),
        Icon: order.deliveryType === 'PICKUP' ? Store : Bike
      },
      { key: 'DELIVERED', label: t('orders.stepDelivered'), Icon: CheckCircle2 }
    ];

    const badgeText = isCancelled
      ? t('orders.cancelledBadge', { number: order.orderNumber })
      : isPendingPay
        ? t('orders.pendingPayBadge', { number: order.orderNumber })
        : t('orders.liveBadge', { number: order.orderNumber });

    const badgeClass = isCancelled
      ? 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
      : isPendingPay
        ? 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
        : 'bg-[var(--color-success-bg)] text-[var(--color-success)]';

    return (
      <article className="space-y-5 rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)] sm:p-6">
        {/* Order Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-color)] pb-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-[var(--radius-full)] px-3 py-1 text-xs font-bold ${badgeClass}`}
              >
                <span className="h-2 w-2 rounded-full bg-current" aria-hidden="true" />
                <span>{badgeText}</span>
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                {formatDate(order.createdAt, {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit'
                })}
              </span>
            </div>
            <p className="text-xs font-medium text-[var(--text-muted)]">
              {t('orders.modeLabel')}:{' '}
              <strong className="text-[var(--text-main)]">
                {order.deliveryType === 'DELIVERY'
                  ? t('orders.modeDelivery')
                  : t('orders.modePickup')}
              </strong>
              {' · '}
              <span className="font-bold text-[var(--color-primary-text)]">
                {formatCurrency(order.totalAmount)}
              </span>
            </p>
          </div>

          {lookedUpOrder && lookedUpOrder.id === order.id && (
            <button
              type="button"
              onClick={() => setLookedUpOrder(null)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-main)] hover:border-[var(--color-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>{t('common.clear')}</span>
            </button>
          )}
        </div>

        {/* 4-Step Stepper or Cancelled Banner */}
        {isCancelled ? (
          <div
            role="alert"
            className="flex items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-4 py-3 text-sm font-bold text-[var(--color-danger)]"
          >
            <XCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{t('orders.stepCancelled')}</span>
          </div>
        ) : (
          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {steps.map((step, idx) => {
              const stepNum = idx + 1;
              const isCompleted = stepNum < stepIndex || order.orderStatus === 'DELIVERED';
              const isCurrent = stepNum === stepIndex && order.orderStatus !== 'DELIVERED';
              const StepIcon = step.Icon;

              return (
                <li
                  key={step.key}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`flex items-center gap-2.5 rounded-[var(--radius-md)] border p-3 ${
                    isCurrent
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary-text)]'
                      : isCompleted
                        ? 'border-[var(--color-success)]/40 bg-[var(--color-success-bg)] text-[var(--color-success)]'
                        : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                      isCurrent
                        ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                        : isCompleted
                          ? 'bg-[var(--color-success)] text-white'
                          : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                    }`}
                  >
                    {isCompleted ? (
                      <Check className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <StepIcon className="h-4 w-4" aria-hidden="true" />
                    )}
                  </span>
                  <span className="text-xs font-bold leading-tight">{step.label}</span>
                </li>
              );
            })}
          </ol>
        )}

        {/* Branch / Delivery Info */}
        <div className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] p-3.5 text-xs">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary-text)]" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-bold text-[var(--text-main)]">
              {order.deliveryType === 'DELIVERY'
                ? t('orders.deliveryAddressLabel')
                : t('orders.pickupBranchLabel')}
            </p>
            {order.deliveryType === 'DELIVERY' ? (
              <p className="text-[var(--text-muted)]">
                {[snap.streetAndNumber, snap.apartmentOrFloor, snap.commune]
                  .filter(Boolean)
                  .join(', ') ||
                  order.branch?.name ||
                  '—'}
              </p>
            ) : (
              <p className="text-[var(--text-muted)]">
                {[order.branch?.name || snap.branchName, order.branch?.address, order.branch?.commune]
                  .filter(Boolean)
                  .join(' · ') || '—'}
              </p>
            )}
          </div>
        </div>

        {/* DTE Bar */}
        {renderDteBar(order)}

        {/* Itemized Breakdown */}
        <div className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-[var(--text-main)]">
            <UtensilsCrossed
              className="h-4 w-4 text-[var(--color-primary-text)]"
              aria-hidden="true"
            />
            <span>{t('orders.orderDetailsTitle')}</span>
          </h3>

          <div className="divide-y divide-[var(--border-color)] rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)]">
            {order.items.map((item) => {
              const details = summarizeOrderItemCustomizations(
                item.customizationsJson,
                formatCurrency
              );

              return (
                <div key={item.id} className="space-y-1.5 p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-bold text-[var(--text-main)]">
                      {item.quantity}x {item.productName}
                    </span>
                    <span className="shrink-0 text-sm font-bold text-[var(--text-main)]">
                      {formatCurrency(item.unitPrice * item.quantity)}
                    </span>
                  </div>

                  {details.modifiers.map((mod, idx) => (
                    <p key={idx} className="text-[var(--text-muted)]">
                      {mod}
                    </p>
                  ))}

                  {details.rollBlocks.map((block, idx) => (
                    <p key={idx} className="text-[var(--text-muted)]">
                      <strong className="text-[var(--text-main)]">{block.title}:</strong>{' '}
                      {block.detail}
                    </p>
                  ))}

                  {details.includedLine && (
                    <p className="text-[var(--text-muted)]">
                      <strong className="text-[var(--text-main)]">
                        {t('cart.includedPrefix')}:
                      </strong>{' '}
                      {details.includedLine}
                    </p>
                  )}

                  {details.fillingLine && (
                    <p className="text-[var(--text-muted)]">
                      <strong className="text-[var(--text-main)]">
                        {details.fillingPrefix === 'upgrade'
                          ? t('cart.upgradePrefix')
                          : t('cart.selectionPrefix')}
                        :
                      </strong>{' '}
                      {details.fillingLine}
                    </p>
                  )}

                  {details.addonLine && (
                    <p className="text-[var(--text-muted)]">
                      <strong className="text-[var(--text-main)]">
                        {t('cart.addonsPrefix')}:
                      </strong>{' '}
                      {details.addonLine}
                    </p>
                  )}

                  {details.notes && (
                    <p className="font-medium text-[var(--color-primary-text)]">
                      {t('cart.notesPrefix')}: {details.notes}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Totals Summary */}
        <div className="space-y-1.5 border-t border-[var(--border-color)] pt-3 text-xs text-[var(--text-muted)]">
          <div className="flex justify-between">
            <span>{t('checkout.subtotalLabel')}</span>
            <span className="font-semibold text-[var(--text-main)]">
              {formatCurrency(order.subtotal)}
            </span>
          </div>
          {order.discountTotal > 0 && (
            <div className="flex justify-between text-[var(--color-success)]">
              <span>
                {t('checkout.discountLabel')}
                {order.couponCode ? ` (${order.couponCode})` : ''}
              </span>
              <span className="font-bold">-{formatCurrency(order.discountTotal)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>{t('checkout.shippingLabel')}</span>
            <span className="font-semibold text-[var(--text-main)]">
              {order.deliveryFee === 0
                ? t('checkout.deliveryQuoteFree')
                : formatCurrency(order.deliveryFee)}
            </span>
          </div>
          <div className="flex justify-between border-t border-[var(--border-color)] pt-2 text-sm font-extrabold text-[var(--text-main)]">
            <span>{t('orders.totalPaidLabel')}</span>
            <span className="text-[var(--color-primary-text)]">
              {formatCurrency(order.totalAmount)}
            </span>
          </div>
          {order.customerNotes && (
            <p className="pt-1 text-xs text-[var(--text-muted)]">
              <strong className="text-[var(--text-main)]">{t('cart.notesPrefix')}:</strong>{' '}
              {order.customerNotes}
            </p>
          )}
        </div>
      </article>
    );
  };

  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-[var(--container-max)] flex-1 px-4 py-8 sm:px-6"
    >
      {/* Page Header */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-main)] sm:text-3xl">
            {t('orders.title')}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">{t('orders.subtitle')}</p>
        </div>

        {activeOrder && (
          <div className="inline-flex items-center gap-1.5 rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)]">
            <RefreshCw className="h-3.5 w-3.5 text-[var(--color-success)]" aria-hidden="true" />
            <span>{t('orders.pollingActiveHint')}</span>
          </div>
        )}
      </div>

      {/* Confirming Payment Banner */}
      {isConfirmingPayment && (
        <div
          role="status"
          aria-live="polite"
          className="mb-6 flex items-center gap-3 rounded-[var(--radius-md)] border border-[var(--color-primary)]/40 bg-[var(--color-primary)]/10 px-4 py-3 text-sm font-bold text-[var(--color-primary-text)]"
        >
          <Loader2 className="h-5 w-5 animate-spin shrink-0" aria-hidden="true" />
          <span>{t('orders.confirmingPayment')}</span>
        </div>
      )}

      {/* Accessible Tabs */}
      <div
        role="tablist"
        aria-label={t('orders.title')}
        className="mb-6 inline-flex w-full max-w-md rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-1"
      >
        <button
          id={currentTabBtnId}
          type="button"
          role="tab"
          aria-selected={activeTab === 'current'}
          aria-controls={currentPanelId}
          onClick={() => setActiveTab('current')}
          className={`min-h-[44px] flex-1 rounded-[var(--radius-sm)] px-4 text-sm font-bold transition-colors ${
            activeTab === 'current'
              ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)] shadow-[var(--shadow-sm)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
          }`}
        >
          {t('orders.tabCurrent')}
        </button>

        <button
          id={historyTabBtnId}
          type="button"
          role="tab"
          aria-selected={activeTab === 'history'}
          aria-controls={historyPanelId}
          onClick={() => setActiveTab('history')}
          className={`min-h-[44px] flex-1 rounded-[var(--radius-sm)] px-4 text-sm font-bold transition-colors ${
            activeTab === 'history'
              ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)] shadow-[var(--shadow-sm)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
          }`}
        >
          {t('orders.tabHistory')}
        </button>
      </div>

      {/* Tab 1: Current / Looked-up Order + Manual Lookup */}
      <section
        id={currentPanelId}
        role="tabpanel"
        aria-labelledby={currentTabBtnId}
        hidden={activeTab !== 'current'}
        className="space-y-6"
      >
        {isInitialLoading ? (
          <div className="flex min-h-[200px] items-center justify-center rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)]">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-muted)]">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--color-primary-text)]" aria-hidden="true" />
              <span>{t('common.loading')}</span>
            </div>
          </div>
        ) : displayedOrder ? (
          renderOrderCard(displayedOrder)
        ) : (
          <div className="flex flex-col items-center rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-6 py-12 text-center shadow-[var(--shadow-sm)]">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
              <ShoppingBag className="h-8 w-8" aria-hidden="true" />
            </div>
            <h2 className="text-lg font-extrabold text-[var(--text-main)]">
              {t('orders.emptyCurrent')}
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-[var(--text-muted)]">
              {t('orders.emptyCurrentDesc')}
            </p>
            <Link
              href="/"
              className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-primary)] px-6 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] hover:bg-[var(--color-primary-hover)]"
            >
              {t('orders.browseMenuCta')}
            </Link>
          </div>
        )}

        {/* Manual Order Lookup Card */}
        <div className="rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)] sm:p-6">
          <h2 className="mb-3 flex items-center gap-2 text-base font-extrabold text-[var(--text-main)]">
            <Search className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
            <span>{t('orders.lookupTitle')}</span>
          </h2>

          <form
            onSubmit={(e) => void handleManualLookup(e)}
            className="grid grid-cols-1 gap-3 sm:grid-cols-12"
          >
            <div className="sm:col-span-5">
              <label htmlFor={lookupOrderIdInputId} className="sr-only">
                {t('orders.lookupOrderIdPlaceholder')}
              </label>
              <input
                id={lookupOrderIdInputId}
                type="text"
                required
                value={lookupOrderId}
                onChange={(e) => {
                  setLookupOrderId(e.target.value);
                  setLookupError(null);
                }}
                placeholder={t('orders.lookupOrderIdPlaceholder')}
                className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
              />
            </div>

            <div className="sm:col-span-4">
              <label htmlFor={lookupTokenInputId} className="sr-only">
                {t('orders.lookupTokenPlaceholder')}
              </label>
              <input
                id={lookupTokenInputId}
                type="text"
                value={lookupToken}
                onChange={(e) => {
                  setLookupToken(e.target.value);
                  setLookupError(null);
                }}
                placeholder={t('orders.lookupTokenPlaceholder')}
                className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
              />
            </div>

            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={isLookingUp || !lookupOrderId.trim()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 text-sm font-bold text-[var(--text-main)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)] disabled:opacity-55"
              >
                {isLookingUp ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{t('orders.lookupSubmit')}</span>
              </button>
            </div>
          </form>

          {lookupError && (
            <p
              role="alert"
              className="mt-2.5 text-xs font-semibold text-[var(--color-danger)]"
            >
              {lookupError}
            </p>
          )}
        </div>
      </section>

      {/* Tab 2: Paginated History */}
      <section
        id={historyPanelId}
        role="tabpanel"
        aria-labelledby={historyTabBtnId}
        hidden={activeTab !== 'history'}
        className="space-y-6"
      >
        {isInitialLoading ? (
          <div className="flex min-h-[200px] items-center justify-center rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)]">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-muted)]">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--color-primary-text)]" aria-hidden="true" />
              <span>{t('common.loading')}</span>
            </div>
          </div>
        ) : historyOrders.length === 0 ? (
          <div className="flex flex-col items-center rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-6 py-12 text-center shadow-[var(--shadow-sm)]">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
              <Receipt className="h-8 w-8" aria-hidden="true" />
            </div>
            <h2 className="text-lg font-extrabold text-[var(--text-main)]">
              {t('orders.emptyHistory')}
            </h2>
            <Link
              href="/"
              className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-primary)] px-6 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] hover:bg-[var(--color-primary-hover)]"
            >
              {t('orders.browseMenuCta')}
            </Link>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {historyOrders.map((ord) => {
                const isCancelled = ord.orderStatus === 'CANCELLED';
                const isRepeating = repeatingOrderId === ord.id;
                const statusLabel = isCancelled
                  ? t('orders.stepCancelled')
                  : ord.orderStatus === 'DELIVERED'
                    ? t('orders.stepDelivered')
                    : ord.paymentStatus === 'PENDING'
                      ? t('orders.statusPendingPay')
                      : t('orders.statusLiveOrder');

                return (
                  <article
                    key={ord.id}
                    className="flex flex-col justify-between gap-4 rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)] sm:p-5"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-base font-extrabold text-[var(--text-main)]">
                            {t('orders.orderNumberLabel', { number: ord.orderNumber })}
                          </h3>
                          <p className="text-xs text-[var(--text-muted)]">
                            {formatDate(ord.createdAt, {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                          </p>
                        </div>

                        <span
                          className={`rounded-[var(--radius-full)] px-2.5 py-0.5 text-xs font-bold ${
                            isCancelled
                              ? 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
                              : ord.orderStatus === 'DELIVERED'
                                ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                                : 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </div>

                      <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                        {ord.items.map((i) => `${i.quantity}x ${i.productName}`).join(' · ')}
                      </p>

                      {renderDteBar(ord)}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-color)] pt-3">
                      <div>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {t('orders.totalPaidLabel')}
                        </p>
                        <p className="text-base font-extrabold text-[var(--color-primary-text)]">
                          {formatCurrency(ord.totalAmount)}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={isRepeating}
                        onClick={() => void handleRepeatOrder(ord)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 text-xs font-bold text-[var(--text-main)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)] disabled:opacity-55"
                      >
                        {isRepeating ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>{t('orders.repeatOrder')}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {pagination?.hasMore && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  disabled={isLoadingMore}
                  onClick={() => void fetchOrders(currentPage + 1, true)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-6 text-sm font-bold text-[var(--text-main)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)] disabled:opacity-55"
                >
                  {isLoadingMore && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  <span>{t('orders.loadMore')}</span>
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}
