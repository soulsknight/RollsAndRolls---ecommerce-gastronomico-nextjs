'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Camera,
  ChevronLeft,
  ChevronRight,
  FilterX,
  Globe,
  Loader2,
  MessageCircle,
  Phone,
  Receipt,
  Search,
  Store
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { ThermalTicket } from '@/components/shared/ThermalTicket';
import { adminApi } from '@/lib/api/admin';
import { ApiClientError } from '@/lib/api/client';
import type {
  DeliveryType,
  OrderChannel,
  OrderDto,
  OrderHistoryRowDto,
  OrderStatus,
  PaginationMeta,
  PaymentStatus
} from '@/types/api';
import { useAdminShell } from './AdminContext';
import {
  ORDER_CHANNEL_LABELS,
  formatCLP,
  formatSantiagoDateTime
} from './admin-labels';
import {
  OrderDetailModal,
  resolveOrderStatusMeta,
  resolvePaymentMethodLabel
} from './OrderDetailModal';

const HISTORY_STATUS_OPTIONS: Array<{ value: OrderStatus; label: string }> = [
  { value: 'DELIVERED', label: 'Entregado' },
  { value: 'CANCELLED', label: 'Cancelado' },
  { value: 'READY', label: 'Listo para Entrega' },
  { value: 'ON_WAY', label: 'En Reparto' },
  { value: 'RECEIVED', label: 'Recibido' },
  { value: 'COOKING', label: 'En Cocina' }
];

function getPaymentStatusBadge(status: PaymentStatus) {
  switch (status) {
    case 'PAID':
      return {
        label: 'PAGADO',
        className: 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
      };
    case 'FAILED':
      return {
        label: 'FALLIDO',
        className: 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
      };
    default:
      return {
        label: 'PENDIENTE',
        className: 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
      };
  }
}

function renderChannelBadge(channel: OrderChannel | string) {
  const upper = String(channel || 'WEB').toUpperCase();
  if (upper === 'PRESENCIAL' || upper === 'IN_STORE') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-main)]">
        <Store className="h-3 w-3" aria-hidden="true" />
        <span>LOCAL</span>
      </span>
    );
  }
  if (upper === 'WHATSAPP') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-success-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-success)]">
        <MessageCircle className="h-3 w-3" aria-hidden="true" />
        <span>{ORDER_CHANNEL_LABELS.WHATSAPP}</span>
      </span>
    );
  }
  if (upper === 'INSTAGRAM') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-primary)]/12 px-2 py-0.5 text-[11px] font-semibold text-[var(--color-primary-text)]">
        <Camera className="h-3 w-3" aria-hidden="true" />
        <span>{ORDER_CHANNEL_LABELS.INSTAGRAM}</span>
      </span>
    );
  }
  if (upper === 'TELEFONO') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-main)]">
        <Phone className="h-3 w-3" aria-hidden="true" />
        <span>{ORDER_CHANNEL_LABELS.TELEFONO}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-muted)]">
      <Globe className="h-3 w-3" aria-hidden="true" />
      <span>WEB</span>
    </span>
  );
}

export function HistoryView() {
  const { tenant } = useBootstrap();
  const { branches, effectiveBranchId, isTenantAdminUser } = useAdminShell();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState(effectiveBranchId);
  const [statusFilter, setStatusFilter] = useState<OrderStatus | ''>('');
  const [deliveryFilter, setDeliveryFilter] = useState<DeliveryType | ''>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const [orders, setOrders] = useState<OrderHistoryRowDto[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedRow, setSelectedRow] = useState<OrderHistoryRowDto | null>(null);
  const [ticketOrder, setTicketOrder] = useState<OrderDto | null>(null);
  const [prevEffectiveBranchId, setPrevEffectiveBranchId] = useState(effectiveBranchId);

  const requestIdRef = useRef(0);

  if (prevEffectiveBranchId !== effectiveBranchId) {
    setPrevEffectiveBranchId(effectiveBranchId);
    setBranchFilter(effectiveBranchId);
    setPage(1);
  }

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedSearch) {
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, debouncedSearch]);

  const resolvedBranchId = isTenantAdminUser ? branchFilter : effectiveBranchId;

  const loadHistory = useCallback(
    async (targetPage: number, overrideSearch?: string) => {
      const reqId = ++requestIdRef.current;
      setLoading(true);
      setError(null);

      try {
        const res = await adminApi.getOrderHistory({
          q: (overrideSearch !== undefined ? overrideSearch : debouncedSearch) || undefined,
          branchId: resolvedBranchId || undefined,
          status: statusFilter || undefined,
          deliveryType: deliveryFilter || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          page: targetPage,
          limit: 20
        });

        if (reqId !== requestIdRef.current) {
          return;
        }

        const rows = Array.isArray(res.orders) ? res.orders : [];
        const pag = res.pagination ?? {
          page: targetPage,
          limit: 20,
          total: rows.length,
          totalPages: 1
        };

        setOrders(rows);
        setPagination(pag);
      } catch (err) {
        if (reqId !== requestIdRef.current) {
          return;
        }
        const msg =
          err instanceof ApiClientError
            ? err.message
            : 'No pudimos cargar el historial de pedidos.';
        setError(msg);
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [dateFrom, dateTo, debouncedSearch, deliveryFilter, resolvedBranchId, statusFilter]
  );

  useEffect(() => {
    void loadHistory(page);
  }, [loadHistory, page]);

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = searchInput.trim();
    if (trimmed === debouncedSearch && page === 1) {
      void loadHistory(1, trimmed);
      return;
    }
    setDebouncedSearch(trimmed);
    setPage(1);
  };

  const handleClearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setBranchFilter(isTenantAdminUser ? '' : effectiveBranchId);
    setStatusFilter('');
    setDeliveryFilter('');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  };

  const pageNumbers = useMemo(() => {
    const totalPages = Math.max(1, pagination.totalPages || 1);
    const items: Array<number | 'ellipsis-left' | 'ellipsis-right'> = [];
    for (let p = 1; p <= totalPages; p += 1) {
      if (p === 1 || p === totalPages || (p >= page - 1 && p <= page + 1)) {
        items.push(p);
      } else if (p === page - 2) {
        items.push('ellipsis-left');
      } else if (p === page + 2) {
        items.push('ellipsis-right');
      }
    }
    return items;
  }, [page, pagination.totalPages]);

  const lockedBranchLabel = useMemo(() => {
    if (!effectiveBranchId) return 'Sucursal asignada';
    const found = branches.find((b) => b.id === effectiveBranchId);
    return found ? `${found.commune} (${found.name})` : effectiveBranchId;
  }, [branches, effectiveBranchId]);

  return (
    <div className="space-y-5">
      {/* 6-Filter Bar */}
      <form
        onSubmit={handleSearchSubmit}
        className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)]"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative sm:col-span-2">
            <label
              htmlFor="history-search-input"
              className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
            >
              Búsqueda rápida
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                id="history-search-input"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="#Pedido, cliente, teléfono, ID de pago..."
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-9 pr-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="history-filter-branch"
              className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
            >
              Sucursal
            </label>
            {isTenantAdminUser ? (
              <select
                id="history-filter-branch"
                value={branchFilter}
                onChange={(e) => {
                  setBranchFilter(e.target.value);
                  setPage(1);
                }}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
              >
                <option value="">Todas</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.commune} ({b.name}){!b.isOpen ? ' · Pausada' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <div
                id="history-filter-branch"
                aria-label={`Sucursal bloqueada: ${lockedBranchLabel}`}
                className="flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)]/60 px-3 text-sm font-medium text-[var(--text-main)]"
              >
                <span className="truncate">{lockedBranchLabel}</span>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="history-filter-status"
              className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
            >
              Estado
            </label>
            <select
              id="history-filter-status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as OrderStatus | '');
                setPage(1);
              }}
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
            >
              <option value="">Todos</option>
              {HISTORY_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="history-filter-delivery"
              className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
            >
              Modalidad
            </label>
            <select
              id="history-filter-delivery"
              value={deliveryFilter}
              onChange={(e) => {
                setDeliveryFilter(e.target.value as DeliveryType | '');
                setPage(1);
              }}
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
            >
              <option value="">Todas</option>
              <option value="DELIVERY">Delivery</option>
              <option value="PICKUP">Retiro</option>
            </select>
          </div>

          <div className="flex items-end gap-2">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-sm font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>Buscar</span>
            </button>
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-semibold text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
            >
              <FilterX className="h-4 w-4" aria-hidden="true" />
              <span>Limpiar</span>
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 border-t border-[var(--border-color)] pt-3 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label
              htmlFor="history-date-from"
              className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
            >
              Fecha Desde
            </label>
            <input
              id="history-date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
            />
          </div>

          <div>
            <label
              htmlFor="history-date-to"
              className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
            >
              Fecha Hasta
            </label>
            <input
              id="history-date-to"
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
            />
          </div>

          <div className="flex items-end sm:col-span-2 lg:col-span-4">
            <p className="text-xs text-[var(--text-muted)]">
              Si no indicas fecha Desde, el historial consulta los últimos 90 días por defecto.
            </p>
          </div>
        </div>
      </form>

      {/* Orders Table */}
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
              <Receipt className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 className="text-sm font-bold text-[var(--text-main)]">
              Registro Histórico de Ventas y Pedidos
            </h2>
          </div>

          <span className="inline-flex items-center rounded-full bg-[var(--bg-elevated)] px-3 py-1 text-xs font-bold text-[var(--text-main)]">
            {pagination.total} {pagination.total === 1 ? 'resultado' : 'resultados'}
          </span>
        </div>

        {error && (
          <div
            role="alert"
            className="m-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] p-3.5 text-sm text-[var(--color-danger)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {loading && orders.length === 0 ? (
          <div className="flex min-h-[240px] items-center justify-center p-8">
            <div className="flex items-center gap-2.5 text-sm text-[var(--text-muted)]">
              <Loader2
                className="h-5 w-5 animate-spin text-[var(--color-primary-text)]"
                aria-hidden="true"
              />
              <span>Cargando historial de pedidos...</span>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-color)] bg-[var(--bg-elevated)]/60 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="px-4 py-3">Pedido</th>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Sucursal</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Teléfono</th>
                  <th className="px-4 py-3">Modalidad</th>
                  <th className="px-4 py-3">Pago</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {orders.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-sm text-[var(--text-muted)]">
                      No se encontraron compras con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  orders.map((row) => {
                    const statusMeta = resolveOrderStatusMeta(row.orderStatus);
                    const payBadge = getPaymentStatusBadge(row.paymentStatus);

                    return (
                      <tr
                        key={row.id}
                        className="transition-colors hover:bg-[var(--bg-elevated)]/35"
                      >
                        <td className="px-4 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <span className="font-mono text-sm font-extrabold text-[var(--text-main)]">
                              #{row.orderNumber}
                            </span>
                            {renderChannelBadge(row.channel)}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-[var(--text-muted)]">
                          {formatSantiagoDateTime(row.createdAt)}
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-main)]">
                            {row.branchCommune || row.branchName || 'Sin sucursal'}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[var(--text-main)]">
                            {row.customerName || 'Cliente'}
                          </p>
                          {(row.registeredByName || row.registeredBy) && (
                            <p className="text-xs text-[var(--text-muted)]">
                              por {row.registeredByName || row.registeredBy}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-[var(--text-main)]">
                          {row.customerPhone || '—'}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold text-[var(--text-main)]">
                          {row.deliveryType === 'PICKUP' ? 'Retiro' : 'Delivery'}
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-xs font-semibold text-[var(--text-main)]">
                            {resolvePaymentMethodLabel(row.paymentMethod)}
                          </p>
                          <span
                            className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${payBadge.className}`}
                          >
                            {payBadge.label}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${statusMeta.badgeClass}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`}
                              aria-hidden="true"
                            />
                            <span>{statusMeta.label}</span>
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-bold text-[var(--text-main)]">
                          {formatCLP(row.totalAmount)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedRow(row)}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 text-xs font-semibold text-[var(--text-main)] transition-colors hover:border-[var(--color-primary)] hover:bg-[var(--color-primary)] hover:text-[var(--color-primary-foreground)]"
                          >
                            Ver Comprobante
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {pagination.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-color)] px-4 py-3">
            <p className="text-xs font-medium text-[var(--text-muted)]">
              {pagination.totalPages > 1
                ? `Página ${page} de ${pagination.totalPages} (${pagination.total} total)`
                : `${pagination.total} ${pagination.total === 1 ? 'resultado' : 'resultados'}`}
            </p>

            {pagination.totalPages > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Anterior</span>
                </button>

                {pageNumbers.map((item) =>
                  typeof item === 'string' ? (
                    <span key={item} className="px-2 text-xs text-[var(--text-muted)]">
                      ...
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      disabled={loading}
                      aria-current={item === page ? 'page' : undefined}
                      onClick={() => setPage(item)}
                      className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border px-3 text-xs font-bold transition-colors ${
                        item === page
                          ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                          : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      {item}
                    </button>
                  )
                )}

                <button
                  type="button"
                  disabled={page >= pagination.totalPages || loading}
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span>Siguiente</span>
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <OrderDetailModal
        isOpen={Boolean(selectedRow)}
        orderRow={selectedRow}
        isChildModalOpen={Boolean(ticketOrder)}
        onClose={() => setSelectedRow(null)}
        onPrintTicket={(order) => setTicketOrder(order)}
      />

      <ThermalTicket
        order={ticketOrder}
        tenantName={tenant.name}
        isModalOpen={Boolean(ticketOrder)}
        onCloseModal={() => setTicketOrder(null)}
        autoPrint={false}
      />
    </div>
  );
}
