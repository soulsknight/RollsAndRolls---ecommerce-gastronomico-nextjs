'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudRain,
  CreditCard,
  ExternalLink,
  Globe,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Monitor,
  Navigation,
  PackageCheck,
  Phone,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Store,
  TrendingUp,
  Truck,
  UtensilsCrossed,
  X
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { ThermalTicket } from '@/components/shared/ThermalTicket';
import { catalogApi } from '@/lib/api/catalog';
import { ApiClientError } from '@/lib/api/client';
import { ordersApi } from '@/lib/api/orders';
import { useOrderStream } from '@/lib/realtime/useOrderStream';
import { canAccessAdminRoute } from '@/lib/rbac';
import type { AdminKanbanResponse, OrderDto, OrderStatus } from '@/types/api';
import { useAdminShell } from './AdminContext';
import { LiveStatusBadge } from './LiveStatusBadge';
import { formatCLP, formatSantiagoTime } from './admin-labels';
import {
  buildGoogleMapsSearchUrl,
  buildWhatsappOrderNotification,
  computeOrderSla,
  formatEmailOutcomeMessage,
  getChannelBadgeMeta,
  getPaymentLabel,
  hasOrderCustomerEmail,
  partitionKanbanOrders,
  summarizeOrderCustomizations,
  type ChannelIconKey
} from './ops-helpers';

type DeliveryFilter = 'ALL' | 'DELIVERY' | 'PICKUP';

function ChannelIcon({ iconKey }: { iconKey: ChannelIconKey }) {
  switch (iconKey) {
    case 'local':
      return <Store className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'whatsapp':
      return <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'instagram':
      return <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'phone':
      return <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    default:
      return <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function KanbanView() {
  const { tenant, enabledModules } = useBootstrap();
  const { showToast } = useToast();
  const {
    user,
    isTenantAdminUser,
    branches,
    effectiveBranchId,
    storeStatus,
    playBellAlert,
    updateSidebarCounts
  } = useAdminShell();

  const [ordersData, setOrdersData] = useState<AdminKanbanResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deliveryFilter, setDeliveryFilter] = useState<DeliveryFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [completedDrawerOpen, setCompletedDrawerOpen] = useState(false);
  const [mutatingOrderIds, setMutatingOrderIds] = useState<Set<string>>(() => new Set());
  const [resendingEmailIds, setResendingEmailIds] = useState<Set<string>>(() => new Set());
  const [ticketOrder, setTicketOrder] = useState<OrderDto | null>(null);
  const [ticketPrintSeq, setTicketPrintSeq] = useState(0);
  const [slaNowMs, setSlaNowMs] = useState(() => Date.now());
  const [productDescriptions, setProductDescriptions] = useState<Record<string, string>>({});

  const handleQuickPrintTicket = useCallback((order: OrderDto) => {
    setTicketOrder(order);
    setTicketPrintSeq((prev) => prev + 1);
  }, []);

  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const isFirstLoadRef = useRef(true);
  const requestSeqRef = useRef(0);

  const canOpenBranches = canAccessAdminRoute(user.role, enabledModules, 'sucursales');
  const canOpenKds = canAccessAdminRoute(user.role, enabledModules, 'kds');

  const activeDeliveryZoneBranch = useMemo(() => {
    if (effectiveBranchId) {
      return branches.find((b) => b.id === effectiveBranchId) ?? null;
    }
    if (!isTenantAdminUser && user.branchId) {
      return branches.find((b) => b.id === user.branchId) ?? null;
    }
    return null;
  }, [branches, effectiveBranchId, isTenantAdminUser, user.branchId]);

  const deliveryRadiusLabel = useMemo(() => {
    if (!activeDeliveryZoneBranch) {
      return null;
    }
    const baseKm = Number(activeDeliveryZoneBranch.deliveryBaseRadiusKm ?? 3.0);
    const kmText = Number.isInteger(baseKm) ? String(baseKm) : baseKm.toFixed(1);
    return `Zona Delivery: ${kmText} km`;
  }, [activeDeliveryZoneBranch]);

  const loadLiveOrders = useCallback(
    async (options: { silent?: boolean } = {}) => {
      const seq = ++requestSeqRef.current;
      if (options.silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const data = await ordersApi.getAdminOrders(effectiveBranchId || undefined);
        if (seq !== requestSeqRef.current) {
          return;
        }

        const paidActive = (data.orders || []).filter(
          (o) => o.paymentStatus === 'PAID' && o.orderStatus !== 'CANCELLED'
        );

        let newlyArrivedCount = 0;
        if (!isFirstLoadRef.current) {
          for (const ord of paidActive) {
            if (!knownOrderIdsRef.current.has(ord.id)) {
              newlyArrivedCount += 1;
            }
          }
        }

        knownOrderIdsRef.current = new Set(paidActive.map((o) => o.id));
        isFirstLoadRef.current = false;

        setOrdersData(data);
        setErrorMsg(null);
        updateSidebarCounts({ activeOrders: data.kpis?.activeOrdersCount ?? 0 });

        if (newlyArrivedCount > 0) {
          playBellAlert();
          showToast(
            newlyArrivedCount === 1
              ? 'Nuevo pedido pagado recibido en cocina.'
              : `${newlyArrivedCount} nuevos pedidos pagados recibidos en cocina.`,
            'success'
          );
        }
      } catch (err) {
        if (seq !== requestSeqRef.current) {
          return;
        }
        const msg = err instanceof Error ? err.message : 'Error cargando pedidos en vivo.';
        setErrorMsg(msg);
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [effectiveBranchId, playBellAlert, showToast, updateSidebarCounts]
  );

  // Reset new-order chime memory when switching branches
  useEffect(() => {
    isFirstLoadRef.current = true;
    knownOrderIdsRef.current.clear();
    void loadLiveOrders();
  }, [effectiveBranchId, loadLiveOrders]);

  // M5.2: tiempo real por SSE; cada aviso dispara la misma consulta autenticada de siempre.
  const { status: streamStatus } = useOrderStream({
    branchId: effectiveBranchId,
    onChange: () => void loadLiveOrders({ silent: true })
  });

  // Respaldo: con el stream en vivo basta un chequeo lento; si cae, vuelve el intervalo de 15 s.
  const pollIntervalMs = streamStatus === 'live' ? 60000 : 15000;
  useEffect(() => {
    const pollTimer = window.setInterval(() => {
      void loadLiveOrders({ silent: true });
    }, pollIntervalMs);
    return () => window.clearInterval(pollTimer);
  }, [loadLiveOrders, pollIntervalMs]);

  // 30s SLA timer tick
  useEffect(() => {
    const slaTimer = window.setInterval(() => {
      setSlaNowMs(Date.now());
    }, 30000);
    return () => window.clearInterval(slaTimer);
  }, []);

  // Optional catalog descriptions for recipeHint
  useEffect(() => {
    let active = true;
    void catalogApi
      .getCatalog(effectiveBranchId || undefined)
      .then((res) => {
        if (!active) return;
        const map: Record<string, string> = {};
        for (const prod of res.products || []) {
          if (prod.id && prod.description) {
            map[prod.id] = prod.description;
          }
        }
        setProductDescriptions(map);
      })
      .catch(() => {
        // Non-blocking hint lookup
      });
    return () => {
      active = false;
    };
  }, [effectiveBranchId]);

  const partitioned = useMemo(
    () => partitionKanbanOrders(ordersData?.orders ?? [], deliveryFilter, searchQuery, new Date(slaNowMs)),
    [ordersData?.orders, deliveryFilter, searchQuery, slaNowMs]
  );

  const handleStatusTransition = useCallback(
    async (order: OrderDto, nextStatus: OrderStatus, shouldOpenWhatsapp: boolean) => {
      if (mutatingOrderIds.has(order.id)) {
        return;
      }

      setMutatingOrderIds((prev) => {
        const next = new Set(prev);
        next.add(order.id);
        return next;
      });

      try {
        const res = await ordersApi.updateOrderStatus(order.id, {
          orderStatus: nextStatus,
          ...(order.version ? { version: order.version } : {})
        });

        const updatedOrder = res.order || order;
        const fallbackWa = buildWhatsappOrderNotification(updatedOrder, branches, tenant.name);
        const finalWaUrl = res.whatsappUrl || fallbackWa.url;

        const isNotifyTransition = nextStatus === 'READY' || nextStatus === 'ON_WAY';
        const statusSummary = isNotifyTransition
          ? `Pedido #${order.orderNumber} actualizado. ${formatEmailOutcomeMessage(res)}`
          : nextStatus === 'DELIVERED'
            ? `Pedido #${order.orderNumber} marcado como entregado.`
            : nextStatus === 'COOKING'
              ? `Pedido #${order.orderNumber} devuelto a cocina.`
              : `Pedido #${order.orderNumber} actualizado.`;

        const toastType = isNotifyTransition && res.emailError ? 'warning' : 'success';

        if (shouldOpenWhatsapp && finalWaUrl) {
          const popup = window.open(finalWaUrl, '_blank', 'noopener,noreferrer');
          if (!popup) {
            showToast(`${statusSummary} El navegador bloqueó la ventana de WhatsApp.`, 'warning', {
              actionLabel: 'Abrir WhatsApp',
              onAction: () => {
                window.open(finalWaUrl, '_blank', 'noopener,noreferrer');
              },
              durationMs: 7000
            });
          } else {
            showToast(statusSummary, toastType);
          }
        } else {
          showToast(statusSummary, toastType);
        }

        await loadLiveOrders({ silent: true });
      } catch (err) {
        if (err instanceof ApiClientError && (err.status === 409 || err.code === 'ORDER_VERSION_CONFLICT')) {
          showToast(err.message || 'El pedido fue actualizado por otro operador. Recargando...', 'info');
          await loadLiveOrders({ silent: true });
        } else if (err instanceof ApiClientError && err.status === 400 && order.orderStatus === 'DELIVERED') {
          showToast(
            err.message ||
              'Este pedido ya está entregado y cerrado; el servidor no permite revertir pedidos entregados.',
            'warning',
            { durationMs: 6000 }
          );
        } else {
          const msg = err instanceof Error ? err.message : 'No se pudo actualizar el estado del pedido.';
          showToast(msg, 'error');
        }
      } finally {
        setMutatingOrderIds((prev) => {
          const next = new Set(prev);
          next.delete(order.id);
          return next;
        });
      }
    },
    [branches, loadLiveOrders, mutatingOrderIds, showToast, tenant.name]
  );

  const handleResendEmail = useCallback(
    async (order: OrderDto) => {
      if (resendingEmailIds.has(order.id)) {
        return;
      }

      setResendingEmailIds((prev) => {
        const next = new Set(prev);
        next.add(order.id);
        return next;
      });

      try {
        const res = await ordersApi.resendOrderEmail(order.id, 'STATUS');
        showToast(
          res.message || formatEmailOutcomeMessage(res),
          res.emailSent ? 'success' : 'warning'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error al reenviar correo.';
        showToast(msg, 'error');
      } finally {
        setResendingEmailIds((prev) => {
          const next = new Set(prev);
          next.delete(order.id);
          return next;
        });
      }
    },
    [resendingEmailIds, showToast]
  );

  const kpis = ordersData?.kpis ?? {
    totalSalesCLP: 0,
    activeOrdersCount: 0,
    averageTicketCLP: 0,
    totalOrdersCount: 0
  };
  const branchRanking = ordersData?.branchRanking ?? [];

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <section aria-label="Indicadores en vivo" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Ventas Totales ($ CLP)
            </p>
            <TrendingUp className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-[var(--text-main)]">
            {formatCLP(kpis.totalSalesCLP)}
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Pedidos Activos en Cocina
            </p>
            <UtensilsCrossed className="h-4 w-4 text-[var(--color-secondary-text)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-[var(--text-main)]">
            {kpis.activeOrdersCount}
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Ticket Promedio
            </p>
            <ShoppingBag className="h-4 w-4 text-[var(--color-accent-text)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-[var(--text-main)]">
            {formatCLP(kpis.averageTicketCLP)}
          </p>
        </div>
      </section>

      {/* Comparative Branch Ranking (TENANT_ADMIN / Global only) */}
      {isTenantAdminUser && branchRanking.length > 0 && (
        <section
          aria-label="Ranking comparativo por sucursal"
          className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)]"
        >
          <p className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Comparativa de Ventas por Sucursal
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {branchRanking.map((row, idx) => (
              <div
                key={row.branchId}
                className="flex items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-extrabold uppercase tracking-wide text-[var(--text-main)]">
                    #{idx + 1} SUCURSAL {String(row.commune || row.name).toUpperCase()}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {row.ordersCount} pedidos pagados
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-extrabold text-[var(--text-main)]">
                    {formatCLP(row.revenueCLP)}
                  </p>
                  <span
                    className={`mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      row.isOpen
                        ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                        : 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
                    }`}
                  >
                    {row.isOpen ? 'Abierto' : 'Pausado'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Kanban Toolbar */}
      <section
        aria-label="Filtros y accesos de operación"
        className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)]"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Left: Pills + Search */}
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Filtrar por modalidad" className="flex items-center gap-1.5">
              {(
                [
                  { id: 'ALL', label: 'Todos' },
                  { id: 'DELIVERY', label: 'Delivery' },
                  { id: 'PICKUP', label: 'Retiro' }
                ] as const
              ).map((pill) => {
                const active = deliveryFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDeliveryFilter(pill.id)}
                    className={`inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] border px-3.5 text-xs font-bold transition-colors ${
                      active
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                        : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            <div className="relative min-w-[230px] flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar #Pedido, cliente o plato..."
                aria-label="Buscar pedido por número, cliente, teléfono o producto"
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] pl-9 pr-12 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-0 top-1/2 inline-flex h-11 w-11 min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => void loadLiveOrders({ silent: true })}
              disabled={refreshing}
              aria-label="Actualizar pedidos ahora"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Actualizar</span>
            </button>
          </div>

          {/* Right: Status Pills, Completed Drawer, KDS Mode */}
          <div className="flex flex-wrap items-center gap-2">
            <LiveStatusBadge status={streamStatus} />
            {storeStatus.weatherSurchargeActive && (
              <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-warning)]/40 bg-[var(--color-warning-bg)] px-3 text-xs font-bold text-[var(--color-warning)]">
                <CloudRain className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Tarifa Clima +{formatCLP(storeStatus.weatherSurchargeAmount ?? 500)}</span>
              </span>
            )}

            {deliveryRadiusLabel &&
              (canOpenBranches ? (
                <Link
                  href="/admin/sucursales"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                >
                  <MapPin className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                  <span>{deliveryRadiusLabel}</span>
                </Link>
              ) : (
                <div className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-main)]">
                  <MapPin className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                  <span>{deliveryRadiusLabel}</span>
                </div>
              ))}

            <button
              type="button"
              aria-expanded={completedDrawerOpen}
              onClick={() => setCompletedDrawerOpen((prev) => !prev)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
            >
              <CheckCircle2 className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
              <span>Completados hoy ({partitioned.completedToday.length})</span>
              {completedDrawerOpen ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            {canOpenKds && (
              <Link
                href="/admin/kds"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-secondary)] px-3.5 text-xs font-bold text-[var(--color-secondary-foreground)] hover:bg-[var(--color-secondary-hover)]"
              >
                <Monitor className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Modo Pantalla Cocina</span>
              </Link>
            )}
          </div>
        </div>

        {/* Collapsible Completed Today Drawer */}
        {completedDrawerOpen && (
          <div className="border-t border-[var(--border-color)] pt-3">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold text-[var(--text-main)]">
                Pedidos entregados y cerrados hoy
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                Filas compactas · Reenviar aviso o revertir si se marcó por error
              </p>
            </div>

            {partitioned.completedToday.length === 0 ? (
              <p className="rounded-[var(--radius-sm)] border border-dashed border-[var(--border-color)] bg-[var(--bg-main)] px-4 py-4 text-center text-xs text-[var(--text-muted)]">
                No hay pedidos entregados hoy con los filtros actuales.
              </p>
            ) : (
              <div className="space-y-2">
                {partitioned.completedToday.map((order) => {
                  const isPickup = order.deliveryType === 'PICKUP';
                  const snap = order.addressSnapshotJson ?? {};
                  const customerName = String(snap.customerName || 'Cliente');
                  const branchLabel =
                    order.branch?.commune || snap.branchCommune || order.branch?.name || 'Local';
                  const channelMeta = getChannelBadgeMeta(order.channel);
                  const waInfo = buildWhatsappOrderNotification(order, branches, tenant.name);
                  const hasEmail = hasOrderCustomerEmail(order);
                  const isMutating = mutatingOrderIds.has(order.id);
                  const isResending = resendingEmailIds.has(order.id);
                  const revertStatus: OrderStatus = isPickup ? 'READY' : 'ON_WAY';

                  return (
                    <div
                      key={order.id}
                      className="flex flex-col gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-extrabold text-[var(--color-primary-text)]">
                          #{order.orderNumber}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {formatSantiagoTime(order.deliveredAt || order.createdAt)}
                        </span>
                        <span className="rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-0.5 font-semibold text-[var(--text-main)]">
                          {branchLabel}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold ${channelMeta.badgeClass}`}
                        >
                          <ChannelIcon iconKey={channelMeta.iconKey} />
                          {channelMeta.label}
                        </span>
                        <span className="rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-0.5 font-semibold text-[var(--text-muted)]">
                          {isPickup ? 'RETIRO' : 'DELIVERY'}
                        </span>
                        <span className="font-bold text-[var(--text-main)]">{customerName}</span>
                        <span className="font-extrabold text-[var(--text-main)]">
                          {formatCLP(order.totalAmount)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {waInfo.hasPhone && waInfo.url && (
                          <a
                            href={waInfo.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--color-success)]/40 bg-[var(--color-success-bg)] px-2.5 text-xs font-bold text-[var(--color-success)] hover:opacity-90"
                          >
                            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Reenviar WhatsApp</span>
                          </a>
                        )}

                        {hasEmail && (
                          <button
                            type="button"
                            disabled={isResending}
                            onClick={() => void handleResendEmail(order)}
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                          >
                            <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Reenviar Correo</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleQuickPrintTicket(order)}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Comanda</span>
                        </button>

                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() => void handleStatusTransition(order, revertStatus, false)}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--color-warning)]/40 bg-[var(--color-warning-bg)] px-2.5 text-xs font-bold text-[var(--color-warning)] hover:opacity-90 disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Revertir</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-4 py-3 text-sm font-semibold text-[var(--color-danger)]"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => void loadLiveOrders()}
            className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-current px-3 text-xs font-bold"
          >
            Reintentar
          </button>
        </div>
      )}

      {loading && !ordersData ? (
        <div
          role="status"
          aria-live="polite"
          className="flex min-h-[240px] flex-col items-center justify-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-8"
        >
          <Loader2 className="h-7 w-7 animate-spin text-[var(--color-primary-text)]" aria-hidden="true" />
          <p className="text-sm font-medium text-[var(--text-muted)]">Cargando tablero de cocina...</p>
        </div>
      ) : (
        /* 2-Column FIFO Board */
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Column 1: EN COCINA */}
          <section
            aria-label="En cocina por orden de llegada"
            className="flex flex-col rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)]"
          >
            <header className="flex items-center justify-between gap-3 border-b border-[var(--border-color)] px-4 py-3.5">
              <div className="flex items-center gap-2">
                <UtensilsCrossed className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                <h2 className="text-sm font-extrabold uppercase tracking-wide text-[var(--text-main)]">
                  EN COCINA (ORDEN DE LLEGADA)
                </h2>
              </div>
              <span className="inline-flex min-w-[28px] items-center justify-center rounded-full bg-[var(--color-primary)]/12 px-2.5 py-0.5 text-xs font-extrabold text-[var(--color-primary-text)]">
                {partitioned.cookingFiltered.length}
              </span>
            </header>

            <div className="space-y-4 p-4">
              {partitioned.cookingFiltered.length === 0 ? (
                <div className="rounded-[var(--radius-sm)] border border-dashed border-[var(--border-color)] bg-[var(--bg-main)] px-4 py-10 text-center">
                  <p className="text-sm font-bold text-[var(--text-main)]">Sin comandas en preparación</p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Los nuevos pedidos pagados aparecerán aquí automáticamente.
                  </p>
                </div>
              ) : (
                partitioned.cookingFiltered.map((order) => {
                  const sla = computeOrderSla(order.createdAt, slaNowMs);
                  const isPickup = order.deliveryType === 'PICKUP';
                  const snap = order.addressSnapshotJson ?? {};
                  const branchLabel =
                    order.branch?.commune || snap.branchCommune || order.branch?.name || 'Local';
                  const customerName = String(
                    snap.customerName ||
                      [order.user?.firstName, order.user?.lastName].filter(Boolean).join(' ') ||
                      'Cliente'
                  );
                  const customerPhone = String(snap.customerPhone || '').trim();
                  const street = String(snap.streetAndNumber || '').trim();
                  const apt = String(snap.apartmentOrFloor || '').trim();
                  const deliveryNotes = String(snap.deliveryNotes || '').trim();
                  const channelMeta = getChannelBadgeMeta(order.channel);
                  const waInfo = buildWhatsappOrderNotification(order, branches, tenant.name);
                  const isMutating = mutatingOrderIds.has(order.id);
                  const nextStatus: OrderStatus = isPickup ? 'READY' : 'ON_WAY';

                  const slaBorderClass =
                    sla.level === 'crit'
                      ? 'border-l-4 border-l-[var(--color-danger)]'
                      : sla.level === 'warn'
                        ? 'border-l-4 border-l-[var(--color-warning)]'
                        : '';

                  const slaBadgeClass =
                    sla.level === 'crit'
                      ? 'border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
                      : sla.level === 'warn'
                        ? 'border-[var(--color-warning)]/40 bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
                        : 'border-[var(--color-success)]/40 bg-[var(--color-success-bg)] text-[var(--color-success)]';

                  return (
                    <article
                      key={order.id}
                      className={`rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4 shadow-[var(--shadow-sm)] ${slaBorderClass}`}
                    >
                      {/* Top Header */}
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-lg font-extrabold text-[var(--color-primary-text)]">
                            #{order.orderNumber}
                          </span>
                          <span className="text-xs font-semibold text-[var(--text-muted)]">
                            {formatSantiagoTime(order.createdAt)}
                          </span>
                          <span className="rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--text-main)]">
                            {branchLabel}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${channelMeta.badgeClass}`}
                          >
                            <ChannelIcon iconKey={channelMeta.iconKey} />
                            {channelMeta.label}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--text-main)]">
                            {isPickup ? (
                              <>
                                <ShoppingBag className="h-3 w-3" aria-hidden="true" />
                                RETIRO
                              </>
                            ) : (
                              <>
                                <Truck className="h-3 w-3" aria-hidden="true" />
                                DELIVERY
                              </>
                            )}
                          </span>
                        </div>

                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${slaBadgeClass}`}
                        >
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          {sla.label}
                        </span>
                      </div>

                      {/* Customer & Address */}
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-main)]">
                        <div className="font-bold">
                          {customerName}
                          {customerPhone && (
                            <span className="ml-2 font-medium text-[var(--text-muted)]">
                              {customerPhone}
                            </span>
                          )}
                        </div>
                        {order.registeredByName && (
                          <span className="text-[11px] text-[var(--text-muted)]">
                            Caja: {order.registeredByName}
                          </span>
                        )}
                      </div>

                      {!isPickup && street && (
                        <p className="mt-1 flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-primary-text)]" aria-hidden="true" />
                          <span>
                            {street}
                            {apt ? `, ${apt}` : ''}
                          </span>
                        </p>
                      )}

                      {/* Preparation Items */}
                      <div className="mt-3 space-y-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
                        {(order.items || []).map((item) => {
                          const parsed = summarizeOrderCustomizations(item.customizationsJson);
                          const recipeHint =
                            !parsed.hasRollBreakdown &&
                            parsed.modifierLines.length === 0 &&
                            productDescriptions[item.productId]
                              ? productDescriptions[item.productId]
                              : '';

                          return (
                            <div
                              key={item.id}
                              className="border-b border-dashed border-[var(--border-color)] pb-2 last:border-b-0 last:pb-0"
                            >
                              <div className="flex items-start justify-between gap-2 text-sm font-extrabold text-[var(--text-main)]">
                                <span>
                                  {item.quantity}x {item.productName}
                                </span>
                                <span className="shrink-0 text-xs font-bold text-[var(--text-muted)]">
                                  {formatCLP(item.unitPrice * item.quantity)}
                                </span>
                              </div>

                              {parsed.modifierLines.length > 0 && (
                                <ul className="mt-1 space-y-0.5 pl-3 text-xs text-[var(--text-main)]">
                                  {parsed.modifierLines.map((line, i) => (
                                    <li key={i}>- {line}</li>
                                  ))}
                                </ul>
                              )}

                              {parsed.rollBlocks.length > 0 && (
                                <ul className="mt-1 space-y-0.5 pl-3 text-xs font-semibold text-[var(--text-main)]">
                                  {parsed.rollBlocks.map((block) => (
                                    <li key={block.groupId}>
                                      <span className="text-[var(--color-primary-text)]">{block.prefix}:</span>{' '}
                                      {block.detailText}
                                    </li>
                                  ))}
                                </ul>
                              )}

                              {parsed.includedLines.length > 0 && (
                                <p className="mt-1 pl-3 text-xs text-[var(--text-muted)]">
                                  Incluido: {parsed.includedLines.join(', ')}
                                </p>
                              )}

                              {parsed.upgradeOrLegacyLines.length > 0 && (
                                <p className="mt-1 pl-3 text-xs text-[var(--text-main)]">
                                  {parsed.upgradeOrLegacyLines.join(', ')}
                                </p>
                              )}

                              {parsed.addonLines.length > 0 && (
                                <p className="mt-1 pl-3 text-xs font-medium text-[var(--color-secondary-text)]">
                                  Agregados: {parsed.addonLines.join(', ')}
                                </p>
                              )}

                              {recipeHint && (
                                <p className="mt-1 pl-3 text-[11px] italic text-[var(--text-muted)]">
                                  {recipeHint}
                                </p>
                              )}

                              {parsed.notes && (
                                <p className="mt-1 rounded bg-[var(--color-warning-bg)] px-2 py-1 text-xs font-bold text-[var(--color-warning)]">
                                  Nota plato: {parsed.notes}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* General Notes */}
                      {(order.customerNotes || deliveryNotes) && (
                        <div className="mt-2.5 rounded-[var(--radius-sm)] border border-[var(--color-warning)]/35 bg-[var(--color-warning-bg)] px-3 py-2 text-xs text-[var(--color-warning)]">
                          {order.customerNotes && (
                            <p className="font-bold">Nota cocina: {order.customerNotes}</p>
                          )}
                          {deliveryNotes && (
                            <p className="font-semibold">Ref. entrega: {deliveryNotes}</p>
                          )}
                        </div>
                      )}

                      {/* Payment Summary */}
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-muted)]">
                            <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                            {getPaymentLabel(order.paymentMethod)}
                          </span>
                          <span className="rounded-full bg-[var(--color-success-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--color-success)]">
                            PAGADO
                          </span>
                        </div>
                        <span className="text-sm font-extrabold text-[var(--text-main)]">
                          {formatCLP(order.totalAmount)}
                        </span>
                      </div>

                      {/* Actions */}
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-color)] pt-3">
                        <button
                          type="button"
                          onClick={() => handleQuickPrintTicket(order)}
                          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                        >
                          <Printer className="h-4 w-4" aria-hidden="true" />
                          <span>Imprimir Comanda</span>
                        </button>

                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() =>
                            void handleStatusTransition(order, nextStatus, waInfo.hasPhone)
                          }
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3.5 text-xs font-bold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
                        >
                          {isMutating ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>
                            {isPickup
                              ? 'Listo y Avisar (WhatsApp + Correo)'
                              : 'Despachar y Avisar (WhatsApp + Correo)'}
                          </span>
                        </button>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        {waInfo.hasPhone ? (
                          <>
                            <span className="font-semibold text-[var(--color-success)]">
                              WhatsApp listo ({waInfo.phone})
                            </span>
                            <button
                              type="button"
                              disabled={isMutating}
                              onClick={() => void handleStatusTransition(order, nextStatus, false)}
                              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] px-2 font-semibold text-[var(--text-muted)] underline hover:text-[var(--text-main)] disabled:opacity-50"
                            >
                              Solo cambiar estado
                            </button>
                          </>
                        ) : (
                          <span className="text-[var(--text-muted)]">
                            Sin teléfono WhatsApp (avanza y envía correo si aplica)
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>

          {/* Column 2: POR ENTREGAR / EN REPARTO */}
          <section
            aria-label="Por entregar o en reparto"
            className="flex flex-col rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)]"
          >
            <header className="flex items-center justify-between gap-3 border-b border-[var(--border-color)] px-4 py-3.5">
              <div className="flex items-center gap-2">
                <PackageCheck className="h-4 w-4 text-[var(--color-secondary-text)]" aria-hidden="true" />
                <h2 className="text-sm font-extrabold uppercase tracking-wide text-[var(--text-main)]">
                  POR ENTREGAR / EN REPARTO
                </h2>
              </div>
              <span className="inline-flex min-w-[28px] items-center justify-center rounded-full bg-[var(--color-secondary)]/12 px-2.5 py-0.5 text-xs font-extrabold text-[var(--color-secondary-text)]">
                {partitioned.readyFiltered.length}
              </span>
            </header>

            <div className="space-y-4 p-4">
              {partitioned.readyFiltered.length === 0 ? (
                <div className="rounded-[var(--radius-sm)] border border-dashed border-[var(--border-color)] bg-[var(--bg-main)] px-4 py-10 text-center">
                  <p className="text-sm font-bold text-[var(--text-main)]">
                    Sin pedidos esperando entrega
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Cuando marques una comanda como lista o despachada aparecerá aquí.
                  </p>
                </div>
              ) : (
                partitioned.readyFiltered.map((order) => {
                  const isPickup = order.deliveryType === 'PICKUP';
                  const snap = order.addressSnapshotJson ?? {};
                  const branchLabel =
                    order.branch?.commune || snap.branchCommune || order.branch?.name || 'Local';
                  const customerName = String(
                    snap.customerName ||
                      [order.user?.firstName, order.user?.lastName].filter(Boolean).join(' ') ||
                      'Cliente'
                  );
                  const customerPhone = String(snap.customerPhone || '').trim();
                  const street = String(snap.streetAndNumber || '').trim();
                  const apt = String(snap.apartmentOrFloor || '').trim();
                  const deliveryNotes = String(snap.deliveryNotes || '').trim();
                  const mapsUrl = buildGoogleMapsSearchUrl(order, branchLabel);
                  const channelMeta = getChannelBadgeMeta(order.channel);
                  const waInfo = buildWhatsappOrderNotification(order, branches, tenant.name);
                  const hasEmail = hasOrderCustomerEmail(order);
                  const isMutating = mutatingOrderIds.has(order.id);
                  const isResending = resendingEmailIds.has(order.id);

                  return (
                    <article
                      key={order.id}
                      className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4 shadow-[var(--shadow-sm)]"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-lg font-extrabold text-[var(--color-primary-text)]">
                            #{order.orderNumber}
                          </span>
                          <span className="text-xs font-semibold text-[var(--text-muted)]">
                            {formatSantiagoTime(order.readyAt || order.createdAt)}
                          </span>
                          <span className="rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--text-main)]">
                            {branchLabel}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${channelMeta.badgeClass}`}
                          >
                            <ChannelIcon iconKey={channelMeta.iconKey} />
                            {channelMeta.label}
                          </span>
                        </div>

                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            isPickup
                              ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                              : 'bg-[var(--color-secondary)]/15 text-[var(--color-secondary-text)]'
                          }`}
                        >
                          {isPickup ? 'Avisado · Esperando retiro' : 'Avisado · En reparto'}
                        </span>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <p className="font-bold text-[var(--text-main)]">
                          {customerName}
                          {customerPhone && (
                            <span className="ml-2 font-medium text-[var(--text-muted)]">
                              {customerPhone}
                            </span>
                          )}
                        </p>
                        <span className="text-sm font-extrabold text-[var(--text-main)]">
                          {formatCLP(order.totalAmount)}
                        </span>
                      </div>

                      {/* Delivery Address + Maps Route */}
                      {!isPickup && street && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2">
                          <div className="min-w-0 text-xs">
                            <p className="font-bold text-[var(--text-main)]">
                              {street}
                              {apt ? `, ${apt}` : ''}
                            </p>
                            {deliveryNotes && (
                              <p className="text-[var(--text-muted)]">Ref: {deliveryNotes}</p>
                            )}
                          </div>
                          {mapsUrl && (
                            <a
                              href={mapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-xs font-bold text-[var(--color-primary-text)] hover:bg-[var(--bg-elevated)]"
                            >
                              <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Ruta</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      )}

                      {/* Compact Items Summary */}
                      <div className="mt-2.5 space-y-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2.5 text-xs">
                        {(order.items || []).map((item) => {
                          const parsed = summarizeOrderCustomizations(item.customizationsJson);
                          const summaryParts = [
                            ...parsed.rollBlocks.map((b) => b.fullLine),
                            ...parsed.modifierLines,
                            ...parsed.includedLines,
                            ...parsed.upgradeOrLegacyLines,
                            ...parsed.addonLines
                          ];
                          return (
                            <div key={item.id}>
                              <p className="font-bold text-[var(--text-main)]">
                                {item.quantity}x {item.productName}
                              </p>
                              {summaryParts.length > 0 && (
                                <p className="pl-3 text-[11px] text-[var(--text-muted)]">
                                  {summaryParts.join(' · ')}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Primary & Secondary Actions */}
                      <div className="mt-3 space-y-2 border-t border-[var(--border-color)] pt-3">
                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() => void handleStatusTransition(order, 'DELIVERED', false)}
                          className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-secondary)] px-4 text-xs font-bold text-[var(--color-secondary-foreground)] hover:bg-[var(--color-secondary-hover)] disabled:opacity-60"
                        >
                          {isMutating ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>Confirmar Entrega</span>
                        </button>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {waInfo.hasPhone && waInfo.url && (
                            <a
                              href={waInfo.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--color-success)]/40 bg-[var(--color-success-bg)] px-2.5 text-xs font-bold text-[var(--color-success)] hover:opacity-90"
                            >
                              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Reenviar WhatsApp</span>
                            </a>
                          )}

                          {hasEmail && (
                            <button
                              type="button"
                              disabled={isResending}
                              onClick={() => void handleResendEmail(order)}
                              className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                            >
                              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Reenviar Correo</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleQuickPrintTicket(order)}
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                          >
                            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Comanda</span>
                          </button>

                          <button
                            type="button"
                            disabled={isMutating}
                            onClick={() => void handleStatusTransition(order, 'COOKING', false)}
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)] disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Volver a cocina</span>
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        </div>
      )}

      <ThermalTicket
        order={ticketOrder}
        tenantName={tenant.name}
        isModalOpen={false}
        autoPrint
        printTriggerKey={ticketPrintSeq}
      />
    </div>
  );
}
