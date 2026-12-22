'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileDown,
  FileText,
  Loader2,
  MapPin,
  MessageCircle,
  Printer,
  RefreshCw,
  Send,
  ShoppingBag,
  User,
  X
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { summarizeOrderItemCustomizations } from '@/components/shared/ThermalTicket';
import { adminApi } from '@/lib/api/admin';
import { ApiClientError } from '@/lib/api/client';
import { ordersApi } from '@/lib/api/orders';
import type { DteStatus, OrderDto, OrderHistoryRowDto, OrderStatus } from '@/types/api';
import {
  ORDER_CHANNEL_LABELS,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  buildWhatsAppUrl,
  formatCLP,
  formatSantiagoDateTime,
  type OrderStatusMeta
} from './admin-labels';

const LEGACY_PAYMENT_LABELS: Record<string, string> = {
  CASH: 'Efectivo',
  TRANSFER: 'Transferencia',
  DEBIT_CARD: 'Tarjeta Débito',
  CREDIT_CARD: 'Tarjeta Crédito'
};

export function resolveOrderStatusMeta(status: OrderStatus | string): OrderStatusMeta {
  return (
    ORDER_STATUS_META[status as OrderStatus] ?? {
      label: String(status),
      badgeClass:
        'bg-[var(--bg-elevated)] text-[var(--text-muted)] border border-[var(--border-color)]',
      dotClass: 'bg-[var(--text-muted)]'
    }
  );
}

export function resolvePaymentMethodLabel(method: string | null | undefined): string {
  const raw = String(method ?? '').trim();
  if (!raw) return '—';
  const upper = raw.toUpperCase();
  if (upper in PAYMENT_METHOD_LABELS) {
    return PAYMENT_METHOD_LABELS[upper as keyof typeof PAYMENT_METHOD_LABELS];
  }
  return LEGACY_PAYMENT_LABELS[upper] ?? raw;
}

export interface OrderDetailModalProps {
  isOpen: boolean;
  orderRow: OrderHistoryRowDto | null;
  isChildModalOpen?: boolean;
  onClose: () => void;
  onPrintTicket: (order: OrderDto) => void;
  onOrderUpdated?: (order: OrderDto) => void;
}

type OrderDtoWithDteMeta = OrderDto & {
  hasDtePdf?: boolean;
  hasDteXml?: boolean;
};

function mapHistoryRowToOrderDto(row: OrderHistoryRowDto): OrderDtoWithDteMeta {
  return {
    id: row.id,
    orderNumber: row.orderNumber,
    userId: null,
    branchId: row.branchId,
    channel: row.channel,
    registeredBy: row.registeredBy,
    registeredByName: row.registeredByName,
    registeredByRut: row.registeredByRut,
    deliveryType: row.deliveryType,
    deliveryFee: row.deliveryFee,
    addressSnapshotJson: {
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      customerEmail: row.customerEmail,
      streetAndNumber: row.streetAndNumber,
      apartmentOrFloor: row.apartmentOrFloor,
      deliveryNotes: row.deliveryNotes,
      branchCommune: row.branchCommune,
      branchName: row.branchName
    },
    subtotal: row.subtotal,
    discountTotal: row.discountTotal,
    totalAmount: row.totalAmount,
    couponCode: row.couponCode,
    paymentMethod: row.paymentMethod,
    paymentStatus: row.paymentStatus,
    orderStatus: row.orderStatus,
    externalReference: row.externalReference,
    customerNotes: row.customerNotes,
    dteType: 'BOLETA',
    dteStatus: 'PENDING',
    dteFolio: null,
    dteEnvironment: null,
    dteBillingJson: null,
    dteProvider: null,
    dteIssuedAt: null,
    dteError: null,
    createdAt: row.createdAt,
    paidAt: row.paidAt,
    readyAt: row.readyAt,
    deliveredAt: row.deliveredAt,
    version: 1,
    items: Array.isArray(row.items) ? row.items : [],
    branch: row.branchId
      ? {
          id: row.branchId,
          name: row.branchName,
          commune: row.branchCommune,
          address: '',
          phone: '',
          whatsapp: '',
          scheduleText: '',
          weeklyAvailability: '',
          mapsUrl: '',
          lat: null,
          lng: null,
          deliveryBaseFee: 0,
          deliveryBaseRadiusKm: 0,
          deliveryExtraPerKm: 0,
          deliveryMaxRadiusKm: 0,
          isOpen: true
        }
      : null
  };
}

function getDteStatusBadge(status: DteStatus) {
  switch (status) {
    case 'ISSUED':
      return {
        label: 'EMITIDO',
        className: 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
      };
    case 'FAILED':
      return {
        label: 'FALLIDO',
        className: 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
      };
    case 'SKIPPED':
      return {
        label: 'OMITIDO',
        className: 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
      };
    default:
      return {
        label: 'PENDIENTE',
        className: 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
      };
  }
}

export function OrderDetailModal({
  isOpen,
  orderRow,
  isChildModalOpen = false,
  onClose,
  onPrintTicket,
  onOrderUpdated
}: OrderDetailModalProps) {
  const { enabledModules, tenant } = useBootstrap();
  const { showToast } = useToast();

  const titleId = useId();
  const incidentInputId = useId();

  const [fullOrder, setFullOrder] = useState<OrderDtoWithDteMeta | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);
  const [hydrating, setHydrating] = useState(false);
  const [hydrationError, setHydrationError] = useState<string | null>(null);

  const [isRetryingDte, setIsRetryingDte] = useState(false);
  const [dteFeedback, setDteFeedback] = useState<string | null>(null);

  const [incidentNote, setIncidentNote] = useState('');
  const [isSubmittingIncident, setIsSubmittingIncident] = useState(false);
  const [incidentError, setIncidentError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const hydrateRequestIdRef = useRef(0);

  const handleClose = useCallback(() => {
    if (isRetryingDte || isSubmittingIncident) {
      return;
    }
    onClose();
  }, [isRetryingDte, isSubmittingIncident, onClose]);

  useEffect(() => {
    if (!isOpen || !orderRow) {
      setFullOrder(null);
      setIsHydrated(false);
      setHydrating(false);
      setHydrationError(null);
      setDteFeedback(null);
      setIncidentNote('');
      setIncidentError(null);
      return;
    }

    const fallback = mapHistoryRowToOrderDto(orderRow);
    setFullOrder(fallback);
    setIsHydrated(false);
    setHydrationError(null);
    setDteFeedback(null);
    setIncidentNote('');
    setIncidentError(null);

    const reqId = ++hydrateRequestIdRef.current;
    setHydrating(true);

    void ordersApi
      .getOrderById(orderRow.id)
      .then((res) => {
        if (reqId !== hydrateRequestIdRef.current) return;
        if (res.order) {
          setFullOrder(res.order as OrderDtoWithDteMeta);
          setIsHydrated(true);
        }
      })
      .catch((err) => {
        if (reqId !== hydrateRequestIdRef.current) return;
        const msg =
          err instanceof ApiClientError
            ? err.message
            : 'No pudimos cargar el detalle tributario completo del pedido.';
        setHydrationError(msg);
      })
      .finally(() => {
        if (reqId === hydrateRequestIdRef.current) {
          setHydrating(false);
        }
      });
  }, [isOpen, orderRow]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const timer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 20);

    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = prevOverflow;
      lastFocusedRef.current?.focus?.();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || isChildModalOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isRetryingDte && !isSubmittingIncident) {
        event.preventDefault();
        handleClose();
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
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
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isChildModalOpen, isRetryingDte, isSubmittingIncident, handleClose]);

  const resolvedOrder = useMemo(() => {
    if (fullOrder) return fullOrder;
    return orderRow ? mapHistoryRowToOrderDto(orderRow) : null;
  }, [fullOrder, orderRow]);

  if (!isOpen || !resolvedOrder) {
    return null;
  }

  const snap = resolvedOrder.addressSnapshotJson;
  const customerName =
    snap?.customerName ||
    [resolvedOrder.user?.firstName, resolvedOrder.user?.lastName].filter(Boolean).join(' ') ||
    orderRow?.customerName ||
    'Cliente';
  const customerPhone = snap?.customerPhone || orderRow?.customerPhone || '';
  const customerEmail = snap?.customerEmail || resolvedOrder.user?.email || orderRow?.customerEmail || '';
  const branchLabel =
    resolvedOrder.branch?.commune ||
    snap?.branchCommune ||
    orderRow?.branchCommune ||
    resolvedOrder.branch?.name ||
    'Sucursal';
  const streetAndNumber = snap?.streetAndNumber || orderRow?.streetAndNumber || '';
  const apartmentOrFloor = snap?.apartmentOrFloor || orderRow?.apartmentOrFloor || '';
  const deliveryNotes = snap?.deliveryNotes || orderRow?.deliveryNotes || '';
  const channelLabel =
    resolvedOrder.channel === 'PRESENCIAL' || resolvedOrder.channel === 'IN_STORE'
      ? 'LOCAL'
      : ORDER_CHANNEL_LABELS[resolvedOrder.channel] || resolvedOrder.channel;

  const statusMeta = resolveOrderStatusMeta(resolvedOrder.orderStatus);
  const paymentMethodLabel = resolvePaymentMethodLabel(resolvedOrder.paymentMethod);

  const itemsTextForWa = resolvedOrder.items
    .map((it) => `${it.quantity}x ${it.productName}`)
    .join(', ');
  const tenantBrandName = tenant.name || 'nuestro local';
  const waSummaryMessage = `Hola ${customerName}, te contactamos desde ${tenantBrandName} (${branchLabel}) por tu Pedido #${resolvedOrder.orderNumber} (${itemsTextForWa} · Total ${formatCLP(resolvedOrder.totalAmount)}).`;
  const waUrl = buildWhatsAppUrl(customerPhone, waSummaryMessage);

  const showDteSection =
    resolvedOrder.paymentStatus === 'PAID' &&
    (enabledModules.dteSii !== false ||
      (isHydrated &&
        (resolvedOrder.dteStatus === 'ISSUED' ||
          resolvedOrder.dteStatus === 'FAILED' ||
          resolvedOrder.dteStatus === 'PENDING')));

  const hasDtePdf =
    Boolean(resolvedOrder.hasDtePdf) ||
    (resolvedOrder.dteStatus === 'ISSUED' && Boolean(resolvedOrder.dteFolio));

  const dteBadge = getDteStatusBadge(resolvedOrder.dteStatus);

  const handleRetryDte = async () => {
    setIsRetryingDte(true);
    setDteFeedback(null);
    try {
      const res = await ordersApi.retryOrderDte(resolvedOrder.id);
      const updated = res.order as OrderDtoWithDteMeta;
      setFullOrder(updated);
      setIsHydrated(true);
      onOrderUpdated?.(updated);
      showToast(res.message || `DTE emitido con Folio #${res.folio}.`, 'success');
    } catch (err) {
      if (err instanceof ApiClientError) {
        const payloadOrder =
          err.payload && typeof err.payload === 'object' && 'order' in err.payload
            ? (err.payload as { order?: OrderDtoWithDteMeta }).order
            : undefined;
        if (payloadOrder) {
          setFullOrder(payloadOrder);
          onOrderUpdated?.(payloadOrder);
        }
        setDteFeedback(err.message);
        showToast(err.message, 'error');
      } else {
        const msg = 'No pudimos reintentar la emisión DTE.';
        setDteFeedback(msg);
        showToast(msg, 'error');
      }
    } finally {
      setIsRetryingDte(false);
    }
  };

  const handleIncidentSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIncidentError(null);
    const trimmed = incidentNote.trim();
    if (!trimmed) {
      setIncidentError('Describe la incidencia antes de registrar.');
      return;
    }

    setIsSubmittingIncident(true);
    try {
      const res = await adminApi.registerOrderIncident(resolvedOrder.id, trimmed);
      setIncidentNote('');
      showToast(
        res.message || `Incidencia registrada para el Pedido #${resolvedOrder.orderNumber}.`,
        'success'
      );
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'No pudimos registrar la incidencia.';
      setIncidentError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSubmittingIncident(false);
    }
  };

  const timelineSteps = [
    { label: 'Pedido Creado', time: resolvedOrder.createdAt, completed: true },
    { label: 'Pago Confirmado', time: resolvedOrder.paidAt, completed: Boolean(resolvedOrder.paidAt) },
    { label: 'Listo en Cocina', time: resolvedOrder.readyAt, completed: Boolean(resolvedOrder.readyAt) },
    { label: 'Entregado', time: resolvedOrder.deliveredAt, completed: Boolean(resolvedOrder.deliveredAt) }
  ];

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 id={titleId} className="text-lg font-extrabold text-[var(--text-main)]">
                Comprobante #{resolvedOrder.orderNumber}
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${statusMeta.badgeClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} aria-hidden="true" />
                <span>{statusMeta.label}</span>
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {formatSantiagoDateTime(resolvedOrder.createdAt)} · {branchLabel}
            </p>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={handleClose}
            disabled={isRetryingDte || isSubmittingIncident}
            aria-label="Cerrar comprobante de compra"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)] disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* 1. Customer Info + 2. Delivery Address */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <section className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
              <div className="mb-2.5 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <User className="h-4 w-4" aria-hidden="true" />
                <span>Información del Cliente</span>
              </div>
              <dl className="space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Nombre:</dt>
                  <dd className="font-semibold text-[var(--text-main)]">{customerName}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Teléfono:</dt>
                  <dd className="font-medium text-[var(--text-main)]">{customerPhone || '—'}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Email:</dt>
                  <dd className="truncate font-medium text-[var(--text-main)]">
                    {customerEmail || '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Sucursal:</dt>
                  <dd className="font-semibold text-[var(--text-main)]">{branchLabel}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Canal:</dt>
                  <dd className="font-semibold text-[var(--text-main)]">{channelLabel}</dd>
                </div>
                {(resolvedOrder.registeredByName || resolvedOrder.registeredBy) && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--text-muted)]">Registrado por:</dt>
                    <dd className="font-medium text-[var(--text-main)]">
                      {resolvedOrder.registeredByName || resolvedOrder.registeredBy}
                      {resolvedOrder.registeredByRut ? ` (${resolvedOrder.registeredByRut})` : ''}
                    </dd>
                  </div>
                )}
              </dl>
            </section>

            {resolvedOrder.deliveryType === 'DELIVERY' ? (
              <section className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
                <div className="mb-2.5 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <MapPin className="h-4 w-4" aria-hidden="true" />
                  <span>Dirección de Envío</span>
                </div>
                <dl className="space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--text-muted)]">Calle y N°:</dt>
                    <dd className="text-right font-semibold text-[var(--text-main)]">
                      {streetAndNumber || '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--text-muted)]">Depto / Piso:</dt>
                    <dd className="text-right font-medium text-[var(--text-main)]">
                      {apartmentOrFloor || '—'}
                    </dd>
                  </div>
                  {deliveryNotes && (
                    <div className="pt-1">
                      <dt className="text-[var(--text-muted)]">Notas de entrega:</dt>
                      <dd className="mt-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] p-2 text-[var(--text-main)]">
                        {deliveryNotes}
                      </dd>
                    </div>
                  )}
                </dl>
              </section>
            ) : (
              <section className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
                <div className="mb-2.5 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                  <span>Modalidad de Entrega</span>
                </div>
                <p className="text-sm font-bold text-[var(--text-main)]">Retiro en Local</p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Pedido retirado directamente en sucursal {branchLabel}.
                </p>
              </section>
            )}
          </div>

          {/* 3. Items & Customizations */}
          <section className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Ítems del Pedido ({resolvedOrder.items.length})
            </h3>
            <div className="divide-y divide-[var(--border-color)]">
              {resolvedOrder.items.map((item) => {
                const detailLines = summarizeOrderItemCustomizations(item.customizationsJson);
                return (
                  <div key={item.id} className="py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-bold text-[var(--text-main)]">
                        {item.quantity}x {item.productName}
                      </p>
                      <span className="shrink-0 text-sm font-bold text-[var(--text-main)]">
                        {formatCLP(item.unitPrice * item.quantity)}
                      </span>
                    </div>
                    {detailLines.length > 0 && (
                      <ul className="mt-1 space-y-0.5 pl-4 text-xs text-[var(--text-muted)]">
                        {detailLines.map((line, idx) => (
                          <li key={idx}>• {line}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>

            {resolvedOrder.customerNotes && (
              <div className="mt-3 rounded-[var(--radius-sm)] border border-[var(--color-warning)]/35 bg-[var(--color-warning-bg)] px-3 py-2 text-xs text-[var(--color-warning)]">
                <span className="font-bold">Nota del cliente: </span>
                <span>{resolvedOrder.customerNotes}</span>
              </div>
            )}
          </section>

          {/* 4. Totals & Payment */}
          <section className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Totales y Pago
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <dl className="space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Subtotal:</dt>
                  <dd className="font-medium text-[var(--text-main)]">
                    {formatCLP(resolvedOrder.subtotal)}
                  </dd>
                </div>
                {resolvedOrder.discountTotal > 0 && (
                  <div className="flex justify-between gap-2 text-[var(--color-success)]">
                    <dt>
                      Descuento{resolvedOrder.couponCode ? ` (${resolvedOrder.couponCode})` : ''}:
                    </dt>
                    <dd className="font-semibold">-{formatCLP(resolvedOrder.discountTotal)}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Delivery:</dt>
                  <dd className="font-medium text-[var(--text-main)]">
                    {formatCLP(resolvedOrder.deliveryFee)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2 border-t border-[var(--border-color)] pt-1.5 text-sm font-extrabold text-[var(--color-primary-text)]">
                  <dt>Total:</dt>
                  <dd>{formatCLP(resolvedOrder.totalAmount)}</dd>
                </div>
              </dl>

              <dl className="space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Medio de Pago:</dt>
                  <dd className="font-semibold text-[var(--text-main)]">{paymentMethodLabel}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Estado Pago:</dt>
                  <dd className="font-bold text-[var(--text-main)]">
                    {resolvedOrder.paymentStatus === 'PAID'
                      ? 'PAGADO'
                      : resolvedOrder.paymentStatus === 'FAILED'
                        ? 'FALLIDO'
                        : 'PENDIENTE'}
                  </dd>
                </div>
                {resolvedOrder.externalReference && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--text-muted)]">ID Transacción:</dt>
                    <dd className="truncate font-mono text-[11px] font-semibold text-[var(--text-main)]">
                      {resolvedOrder.externalReference}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          </section>

          {/* 5. DTE SII Section */}
          {showDteSection && (
            <section className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Documento Tributario (DTE SII)
                  </h3>
                </div>

                {hydrating ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Consultando estado SII...</span>
                  </span>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${dteBadge.className}`}
                    >
                      {dteBadge.label}
                    </span>
                    {resolvedOrder.dteEnvironment && (
                      <span className="inline-flex rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-bold uppercase text-[var(--text-muted)]">
                        {resolvedOrder.dteEnvironment === 'sandbox' ? 'SANDBOX' : 'PRODUCCIÓN'}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {hydrationError && (
                <p className="mt-2 text-xs text-[var(--color-warning)]">{hydrationError}</p>
              )}

              {isHydrated && (
                <div className="mt-3 space-y-3 text-xs">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div>
                      <span className="text-[var(--text-muted)]">Documento: </span>
                      <span className="font-semibold text-[var(--text-main)]">
                        {resolvedOrder.dteType === 'FACTURA'
                          ? 'Factura Electrónica (33)'
                          : 'Boleta Electrónica (39)'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)]">Folio: </span>
                      <span className="font-mono font-bold text-[var(--text-main)]">
                        {resolvedOrder.dteFolio ? `#${resolvedOrder.dteFolio}` : 'Sin asignar'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)]">Proveedor / Fecha: </span>
                      <span className="font-medium text-[var(--text-main)]">
                        {resolvedOrder.dteProvider || '—'}
                        {resolvedOrder.dteIssuedAt
                          ? ` · ${formatSantiagoDateTime(resolvedOrder.dteIssuedAt)}`
                          : ''}
                      </span>
                    </div>
                  </div>

                  {resolvedOrder.dteType === 'FACTURA' && resolvedOrder.dteBillingJson && (
                    <div className="rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
                      <p className="mb-1.5 font-bold text-[var(--text-main)]">
                        Datos de Facturación
                      </p>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        <p>
                          <span className="text-[var(--text-muted)]">RUT: </span>
                          <span className="font-semibold">{resolvedOrder.dteBillingJson.rut}</span>
                        </p>
                        <p>
                          <span className="text-[var(--text-muted)]">Razón Social: </span>
                          <span className="font-semibold">
                            {resolvedOrder.dteBillingJson.razonSocial}
                          </span>
                        </p>
                        <p>
                          <span className="text-[var(--text-muted)]">Giro: </span>
                          <span>{resolvedOrder.dteBillingJson.giro}</span>
                        </p>
                        <p>
                          <span className="text-[var(--text-muted)]">Dirección: </span>
                          <span>
                            {resolvedOrder.dteBillingJson.direccion},{' '}
                            {resolvedOrder.dteBillingJson.comuna}
                          </span>
                        </p>
                      </div>
                    </div>
                  )}

                  {resolvedOrder.dteError && resolvedOrder.dteStatus !== 'ISSUED' && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] p-2.5 text-xs text-[var(--color-danger)]"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{resolvedOrder.dteError}</span>
                    </div>
                  )}

                  {dteFeedback && (
                    <p className="text-xs font-medium text-[var(--color-danger)]">{dteFeedback}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {hasDtePdf && (
                      <a
                        href={ordersApi.getOrderDtePdfUrl(resolvedOrder.id)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
                      >
                        <FileDown className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                        <span>Ver / Descargar PDF</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}

                    {enabledModules.dteSii !== false &&
                      resolvedOrder.paymentStatus === 'PAID' &&
                      resolvedOrder.dteStatus !== 'ISSUED' && (
                        <button
                          type="button"
                          onClick={() => void handleRetryDte()}
                          disabled={isRetryingDte}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-xs font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
                        >
                          {isRetryingDte ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <RefreshCw className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>Reintentar Emisión DTE</span>
                        </button>
                      )}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* 6. 4-Step Timeline */}
          <section className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <Clock className="h-4 w-4" aria-hidden="true" />
                <span>Línea de Tiempo</span>
              </div>
              {resolvedOrder.orderStatus === 'CANCELLED' && (
                <span className="inline-flex rounded-full bg-[var(--color-danger-bg)] px-2.5 py-0.5 text-xs font-bold text-[var(--color-danger)]">
                  Pedido Cancelado
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              {timelineSteps.map((step) => (
                <div
                  key={step.label}
                  className={`rounded-[var(--radius-sm)] border p-3 ${
                    step.completed
                      ? 'border-[var(--color-success)]/35 bg-[var(--color-success-bg)]/50'
                      : 'border-[var(--border-color)] bg-[var(--bg-surface)] opacity-75'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2
                      className={`h-4 w-4 shrink-0 ${
                        step.completed
                          ? 'text-[var(--color-success)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-bold text-[var(--text-main)]">{step.label}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    {step.time ? formatSantiagoDateTime(step.time) : '—'}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* 7. Actions & Incident Registration */}
          <section className="space-y-4 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onPrintTicket(resolvedOrder)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)]"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>Imprimir Comanda (80mm)</span>
              </button>

              {waUrl && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-secondary)] px-4 text-sm font-semibold text-[var(--color-secondary-foreground)] transition-colors hover:bg-[var(--color-secondary-hover)]"
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                  <span>WhatsApp al Cliente</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </div>

            <form
              onSubmit={handleIncidentSubmit}
              className="space-y-2 border-t border-[var(--border-color)] pt-3"
              noValidate
            >
              <label
                htmlFor={incidentInputId}
                className="block text-xs font-bold text-[var(--text-main)]"
              >
                Registrar Incidencia / Reclamo (Bitácora AuditLog)
              </label>
              {incidentError && (
                <p role="alert" className="text-xs font-medium text-[var(--color-danger)]">
                  {incidentError}
                </p>
              )}
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id={incidentInputId}
                  type="text"
                  maxLength={500}
                  required
                  value={incidentNote}
                  onChange={(e) => setIncidentNote(e.target.value)}
                  disabled={isSubmittingIncident}
                  placeholder="Describe la incidencia o reclamo (ej: pedido incompleto, cliente insatisfecho)..."
                  className="min-h-[44px] flex-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                />
                <button
                  type="submit"
                  disabled={isSubmittingIncident}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-60"
                >
                  {isSubmittingIncident ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>Registrar Incidencia</span>
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
