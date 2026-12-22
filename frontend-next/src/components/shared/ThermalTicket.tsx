'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { buildTicketCustomizationLines, getActiveThermalPrintAdapter } from '@/lib/print/thermalPrinter';
import type { OrderDto, OrderItemCustomizationsJson, OrderItemDto } from '@/types/api';

export interface ThermalTicketProps {
  order: OrderDto | null;
  tenantName?: string;
  isModalOpen?: boolean;
  onCloseModal?: () => void;
  /** Dispara la impresión 80mm automáticamente al montar la orden (modo 1 clic). */
  autoPrint?: boolean;
  /** Incrementar este contador permite reimprimir el mismo pedido en 1 clic sin reabrir modal. */
  printTriggerKey?: number;
  onPrintComplete?: () => void;
}

export function summarizeOrderItemCustomizations(
  customizations: OrderItemCustomizationsJson | null | undefined
): string[] {
  return buildTicketCustomizationLines(customizations).map((line) => line.text);
}

function TicketSlip({
  order,
  tenantName,
  formattedTime
}: {
  order: OrderDto;
  tenantName: string;
  formattedTime: string;
}) {
  const { t, formatCurrency } = useI18n();
  const snap = order.addressSnapshotJson;
  const branchLabel = order.branch?.commune || order.branch?.name || snap?.branchCommune || '';
  const customerName =
    snap?.customerName ||
    [order.user?.firstName, order.user?.lastName].filter(Boolean).join(' ') ||
    'Cliente';
  const customerPhone = snap?.customerPhone || '';
  const street = snap?.streetAndNumber || '';
  const apt = snap?.apartmentOrFloor || '';
  const deliveryNotes = snap?.deliveryNotes?.trim() || '';

  return (
    <div className="w-[302px] max-w-full bg-white p-3 font-mono text-[12px] leading-snug text-black print:w-[76mm] print:p-1">
      <div className="border-b-2 border-dashed border-black pb-2 text-center">
        <p className="text-sm font-extrabold uppercase tracking-wide">{tenantName}</p>
        {branchLabel && <p className="text-[11px] font-bold uppercase">{branchLabel}</p>}
        <p className="mt-1 text-xl font-black tracking-tight">#{order.orderNumber}</p>
        <p className="text-[11px] font-extrabold uppercase">
          {order.channel} · {order.deliveryType === 'DELIVERY' ? 'DELIVERY' : 'RETIRO'}
        </p>
        <p className="text-[11px]">{formattedTime}</p>
      </div>

      <div className="border-b border-dashed border-black py-2 text-[11px]">
        <p className="font-extrabold uppercase">{t('adminNav.ticketTitle')}</p>
        <p className="font-bold">Cliente: {customerName}</p>
        {customerPhone && <p>Tel: {customerPhone}</p>}
        {order.deliveryType === 'DELIVERY' && street && (
          <p className="font-bold">
            Dir: {street}
            {apt ? `, ${apt}` : ''}
          </p>
        )}
        {deliveryNotes && (
          <p className="mt-1 border border-black px-1.5 py-0.5 text-[11px] font-extrabold uppercase">
            REF: {deliveryNotes}
          </p>
        )}
      </div>

      <div className="border-b border-dashed border-black py-2">
        {order.items.map((item: OrderItemDto) => {
          const lines = buildTicketCustomizationLines(item.customizationsJson);
          return (
            <div key={item.id} className="thermal-ticket-item mb-2.5 last:mb-0">
              <div className="flex items-start justify-between gap-2 text-[13px] font-extrabold">
                <span>
                  {item.quantity}x {item.productName}
                </span>
                <span>{formatCurrency(item.unitPrice * item.quantity)}</span>
              </div>
              {lines.length > 0 && (
                <ul className="mt-1 space-y-1 pl-2 text-[11px]">
                  {lines.map((line, idx) => (
                    <li
                      key={idx}
                      className={
                        line.isHighlight
                          ? 'border border-black bg-black px-1.5 py-0.5 font-extrabold uppercase text-white'
                          : 'font-semibold'
                      }
                    >
                      {line.isHighlight ? `>> ${line.text}` : `- ${line.text}`}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {order.customerNotes?.trim() && (
        <div className="border-b border-dashed border-black py-2 text-[11px]">
          <div className="border-2 border-black p-1.5">
            <p className="font-extrabold uppercase">NOTAS DE COCINA:</p>
            <p className="mt-0.5 font-bold">{order.customerNotes.trim()}</p>
          </div>
        </div>
      )}

      <div className="border-b border-dashed border-black py-2 text-[11px]">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>{formatCurrency(order.subtotal)}</span>
        </div>
        {order.discountTotal > 0 && (
          <div className="flex justify-between">
            <span>Descuento</span>
            <span>-{formatCurrency(order.discountTotal)}</span>
          </div>
        )}
        {order.deliveryFee > 0 && (
          <div className="flex justify-between">
            <span>Delivery</span>
            <span>{formatCurrency(order.deliveryFee)}</span>
          </div>
        )}
        <div className="mt-1 flex justify-between border-t border-black pt-1 text-sm font-black">
          <span>{order.paymentStatus === 'PAID' ? t('adminNav.ticketPaidBadge') : 'TOTAL'}</span>
          <span>{formatCurrency(order.totalAmount)}</span>
        </div>
        <p className="mt-0.5 text-[10px] font-bold uppercase">Medio de pago: {order.paymentMethod}</p>
      </div>

      <p className="pt-2 text-center text-[10px] font-bold uppercase">{t('adminNav.ticketKitchenFooter')}</p>
    </div>
  );
}

export function ThermalTicket({
  order,
  tenantName,
  isModalOpen = false,
  onCloseModal,
  autoPrint = false,
  printTriggerKey = 0,
  onPrintComplete
}: ThermalTicketProps) {
  const { tenant } = useBootstrap();
  const { t, formatDate } = useI18n();
  const [mounted, setMounted] = useState(false);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const lastPrintedSignatureRef = useRef<string | null>(null);
  const onPrintCompleteRef = useRef(onPrintComplete);

  useEffect(() => {
    onPrintCompleteRef.current = onPrintComplete;
  }, [onPrintComplete]);

  useEffect(() => {
    setMounted(true);
  }, []);

  const resolvedTenantName = tenantName?.trim() || tenant?.name?.trim() || 'Mi Local';
  const formattedTime = order ? formatDate(order.createdAt, { dateStyle: 'short', timeStyle: 'short' }) : '';

  const triggerPrint = useCallback(() => {
    if (!order || typeof window === 'undefined') return;
    const adapter = getActiveThermalPrintAdapter();
    if (!adapter.isAvailable()) return;
    void Promise.resolve(adapter.print({ order, tenantName: resolvedTenantName, formattedTime })).finally(
      () => {
        onPrintCompleteRef.current?.();
      }
    );
  }, [order, resolvedTenantName, formattedTime]);

  useEffect(() => {
    if (!autoPrint || !order || !mounted) {
      if (!order) lastPrintedSignatureRef.current = null;
      return;
    }
    const signature = `${order.id}:${printTriggerKey}`;
    if (lastPrintedSignatureRef.current === signature) return;
    lastPrintedSignatureRef.current = signature;

    // Espera un frame para garantizar que el portal `#kitchen-print-ticket` esté pintado en el DOM.
    const rafId = window.requestAnimationFrame(() => {
      triggerPrint();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [autoPrint, order, mounted, printTriggerKey, triggerPrint]);

  useEffect(() => {
    if (!isModalOpen) return;

    lastFocusedRef.current = document.activeElement as HTMLElement | null;

    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 20);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseModal?.();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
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
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      lastFocusedRef.current?.focus?.();
    };
  }, [isModalOpen, onCloseModal]);

  if (!order) return null;

  const printPortal =
    mounted && typeof document !== 'undefined'
      ? createPortal(
          <div id="kitchen-print-ticket" className="kitchen-print-only" aria-hidden="true">
            <TicketSlip order={order} tenantName={resolvedTenantName} formattedTime={formattedTime} />
          </div>,
          document.body
        )
      : null;

  return (
    <>
      {printPortal}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onCloseModal?.();
            }
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="thermal-ticket-modal-title"
            className="flex max-h-[90vh] flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)]"
          >
            <div className="flex items-center justify-between gap-4 border-b border-[var(--border-color)] px-4 py-3">
              <h2 id="thermal-ticket-modal-title" className="text-sm font-bold">
                {t('adminNav.ticketTitle')} #{order.orderNumber}
              </h2>
              <button
                ref={closeBtnRef}
                type="button"
                onClick={onCloseModal}
                aria-label={t('common.close')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="overflow-y-auto bg-[var(--bg-elevated)] p-4">
              <div className="mx-auto overflow-hidden rounded-[var(--radius-sm)] border border-[var(--border-color)] shadow-[var(--shadow-sm)]">
                <TicketSlip order={order} tenantName={resolvedTenantName} formattedTime={formattedTime} />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--border-color)] px-4 py-3">
              <button
                type="button"
                onClick={onCloseModal}
                className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] px-4 text-sm font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
              >
                {t('common.close')}
              </button>
              <button
                type="button"
                onClick={triggerPrint}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)]"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                {t('adminNav.printTicket80mm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
