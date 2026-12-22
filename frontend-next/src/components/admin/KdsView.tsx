'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  Globe,
  KeyRound,
  Loader2,
  LogOut,
  MessageCircle,
  Phone,
  Printer,
  ShoppingBag,
  Store,
  Truck,
  Volume2,
  VolumeX
} from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { ThermalTicket } from '@/components/shared/ThermalTicket';
import { ordersApi } from '@/lib/api/orders';
import { useOrderStream } from '@/lib/realtime/useOrderStream';
import { canAccessAdminRoute } from '@/lib/rbac';
import type { OrderDto } from '@/types/api';
import { useAdminShell } from './AdminContext';
import { LiveStatusBadge } from './LiveStatusBadge';
import { formatSantiagoTime } from './admin-labels';
import {
  computeOrderSla,
  getChannelBadgeMeta,
  summarizeOrderCustomizations,
  type ChannelIconKey
} from './ops-helpers';

function KdsChannelIcon({ iconKey }: { iconKey: ChannelIconKey }) {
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

export function KdsView() {
  const router = useRouter();
  const { logout } = useAuth();
  const { tenant, branding, enabledModules } = useBootstrap();
  const { showToast } = useToast();
  const {
    user,
    isTenantAdminUser,
    branches,
    effectiveBranchId,
    setSelectedBranchId,
    soundEnabled,
    toggleSound,
    playBellAlert,
    updateSidebarCounts,
    openChangePasswordModal
  } = useAdminShell();

  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [clockText, setClockText] = useState(() =>
    formatSantiagoTime(new Date(), { includeSeconds: true })
  );
  const [ticketOrder, setTicketOrder] = useState<OrderDto | null>(null);
  const [ticketPrintSeq, setTicketPrintSeq] = useState(0);

  const handleQuickPrintTicket = useCallback((order: OrderDto) => {
    setTicketOrder(order);
    setTicketPrintSeq((prev) => prev + 1);
  }, []);
  const [slaNowMs, setSlaNowMs] = useState(() => Date.now());
  const [logoSrc, setLogoSrc] = useState(() => branding.logoUrl || '/assets/logo.png');
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const isFirstLoadRef = useRef(true);
  const requestSeqRef = useRef(0);

  const canGoToKanban = canAccessAdminRoute(user.role, enabledModules, 'kanban');

  useEffect(() => {
    setLogoSrc(branding.logoUrl || '/assets/logo.png');
  }, [branding.logoUrl]);

  const activeBranchLabel = useMemo(() => {
    if (effectiveBranchId) {
      const matched = branches.find((b) => b.id === effectiveBranchId);
      return matched?.commune || matched?.name || user.branchCommune || user.branchName || 'Local';
    }
    if (!isTenantAdminUser) {
      return user.branchCommune || user.branchName || 'Local asignado';
    }
    return 'Todas las sucursales';
  }, [branches, effectiveBranchId, isTenantAdminUser, user.branchCommune, user.branchName]);

  const loadKdsOrders = useCallback(
    async (options: { silent?: boolean } = {}) => {
      const seq = ++requestSeqRef.current;
      if (!options.silent) {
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

        setOrders(paidActive);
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
        const msg = err instanceof Error ? err.message : 'Error sincronizando comandas de cocina.';
        setErrorMsg(msg);
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [effectiveBranchId, playBellAlert, showToast, updateSidebarCounts]
  );

  // Reset new-order chime baseline on branch switch
  useEffect(() => {
    isFirstLoadRef.current = true;
    knownOrderIdsRef.current.clear();
    void loadKdsOrders();
  }, [effectiveBranchId, loadKdsOrders]);

  // M5.2: tiempo real por SSE; cada aviso dispara la misma consulta autenticada de siempre.
  const { status: streamStatus } = useOrderStream({
    branchId: effectiveBranchId,
    onChange: () => void loadKdsOrders({ silent: true })
  });

  // Respaldo: con el stream en vivo basta un chequeo lento; si cae, vuelve el intervalo de 15 s.
  const pollIntervalMs = streamStatus === 'live' ? 60000 : 15000;
  useEffect(() => {
    const pollTimer = window.setInterval(() => {
      void loadKdsOrders({ silent: true });
    }, pollIntervalMs);
    return () => window.clearInterval(pollTimer);
  }, [loadKdsOrders, pollIntervalMs]);

  // 1s America/Santiago clock
  useEffect(() => {
    setClockText(formatSantiagoTime(new Date(), { includeSeconds: true }));
    const clockTimer = window.setInterval(() => {
      setClockText(formatSantiagoTime(new Date(), { includeSeconds: true }));
    }, 1000);
    return () => window.clearInterval(clockTimer);
  }, []);

  // 30s SLA tick
  useEffect(() => {
    const slaTimer = window.setInterval(() => {
      setSlaNowMs(Date.now());
    }, 30000);
    return () => window.clearInterval(slaTimer);
  }, []);

  const cookingOrders = useMemo(
    () =>
      orders
        .filter((o) => o.orderStatus === 'RECEIVED' || o.orderStatus === 'COOKING')
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    [orders]
  );

  useEffect(() => {
    if (!canGoToKanban) {
      return;
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) {
        return;
      }
      if (document.querySelector('[role="dialog"]')) {
        return;
      }
      router.push('/admin/kanban');
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [canGoToKanban, router]);

  const handleLogout = async () => {
    if (isLoggingOut) {
      return;
    }
    setIsLoggingOut(true);
    try {
      await logout();
      router.replace('/admin/login');
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0D11] text-white">
      {/* High-Contrast Fullscreen KDS Header */}
      <header className="sticky top-0 z-20 border-b-2 border-[#262D3D] bg-[#131720] px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Brand + Branch Context */}
          <div className="flex min-w-0 items-center gap-3">
            <img
              src={logoSrc}
              alt={tenant.name}
              onError={() => setLogoSrc('/assets/logo.png')}
              className="h-11 w-11 shrink-0 rounded-full object-contain"
            />
            <div className="min-w-0">
              <h1 className="truncate text-base font-black uppercase tracking-wide text-white sm:text-lg">
                {tenant.name.toUpperCase()} · PANTALLA DE COCINA
              </h1>
              <p className="truncate text-xs font-medium text-slate-300">
                {activeBranchLabel} · Solo Lectura · Auto-actualización cada 15s
              </p>
            </div>
          </div>

          {/* Live Counter, Clock & Standalone Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            {isTenantAdminUser && branches.length > 0 && (
              <div>
                <label htmlFor="kds-branch-select" className="sr-only">
                  Filtrar pantalla de cocina por sucursal
                </label>
                <select
                  id="kds-branch-select"
                  value={effectiveBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  className="min-h-[44px] rounded-lg border border-[#2E374B] bg-[#0B0D11] px-3 text-xs font-bold text-white"
                >
                  <option value="">Todas las sucursales</option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.commune || branch.name}
                      {branch.isOpen ? '' : ' (Pausada)'}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div
              aria-live="polite"
              className="inline-flex min-h-[44px] items-center rounded-lg border border-[#FF6B2C]/50 bg-[#FF6B2C]/15 px-3.5 text-sm font-black tracking-wide text-[#FF8A57]"
            >
              {cookingOrders.length} EN PREPARACIÓN
            </div>

            <LiveStatusBadge status={streamStatus} dark />

            <div
              aria-label="Hora actual en Santiago"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#2E374B] bg-[#0B0D11] px-3.5 font-mono text-base font-extrabold tracking-wider text-emerald-300"
            >
              <Clock className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>{clockText || '--:--:--'}</span>
            </div>

            <button
              type="button"
              onClick={toggleSound}
              aria-pressed={soundEnabled}
              aria-label={soundEnabled ? 'Silenciar timbre de cocina' : 'Activar timbre de cocina'}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition-colors ${
                soundEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                  : 'border-[#2E374B] bg-[#1C2230] text-slate-300 hover:text-white'
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{soundEnabled ? 'Timbre activo' : 'Silenciado'}</span>
            </button>

            <button
              type="button"
              onClick={openChangePasswordModal}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#2E374B] bg-[#1C2230] px-3 text-xs font-bold text-slate-100 hover:bg-[#262E40]"
            >
              <KeyRound className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
              <span>Cambiar contraseña</span>
            </button>

            {canGoToKanban && (
              <Link
                href="/admin/kanban"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#2E374B] bg-[#1C2230] px-3.5 text-xs font-bold text-white hover:bg-[#262E40]"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Volver al Kanban</span>
              </Link>
            )}

            <button
              type="button"
              disabled={isLoggingOut}
              onClick={() => void handleLogout()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3 text-xs font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-60"
            >
              {isLoggingOut ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>Cerrar sesión</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main KDS Grid */}
      <main className="flex-1 p-4 sm:p-6">
        {errorMsg && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-500/50 bg-red-500/15 px-4 py-3 text-sm font-bold text-red-200"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
              {errorMsg}
            </span>
            <button
              type="button"
              onClick={() => void loadKdsOrders()}
              className="min-h-[44px] rounded-lg border border-red-400/50 px-3 text-xs font-bold text-white hover:bg-red-500/20"
            >
              Reintentar
            </button>
          </div>
        )}

        {loading && orders.length === 0 ? (
          <div
            role="status"
            aria-live="polite"
            className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-slate-300"
          >
            <Loader2 className="h-10 w-10 animate-spin text-[#FF6B2C]" aria-hidden="true" />
            <p className="text-base font-bold">Sincronizando comandas de cocina...</p>
          </div>
        ) : cookingOrders.length === 0 ? (
          <div className="flex min-h-[60vh] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#262D3D] bg-[#131720]/70 p-8 text-center">
            <CheckCircle2 className="h-14 w-14 text-emerald-400" aria-hidden="true" />
            <h2 className="mt-4 text-2xl font-black tracking-tight text-white">Cocina al día</h2>
            <p className="mt-2 max-w-md text-sm font-medium text-slate-300">
              No hay comandas pendientes de preparación en este momento.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {cookingOrders.map((order) => {
              const sla = computeOrderSla(order.createdAt, slaNowMs);
              const isPickup = order.deliveryType === 'PICKUP';
              const snap = order.addressSnapshotJson ?? {};
              const customerName = String(
                snap.customerName ||
                  [order.user?.firstName, order.user?.lastName].filter(Boolean).join(' ') ||
                  'Cliente'
              );
              const branchLabel =
                order.branch?.commune || snap.branchCommune || order.branch?.name || 'Local';
              const deliveryNotes = String(snap.deliveryNotes || '').trim();
              const channelMeta = getChannelBadgeMeta(order.channel);

              const cardBorderClass =
                sla.level === 'crit'
                  ? 'border-[#EF4444]'
                  : sla.level === 'warn'
                    ? 'border-[#F59E0B]'
                    : 'border-[#2A3347]';

              const slaPillClass =
                sla.level === 'crit'
                  ? 'border-red-400/50 bg-red-500/20 text-red-200'
                  : sla.level === 'warn'
                    ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                    : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200';

              return (
                <article
                  key={order.id}
                  className={`flex flex-col rounded-xl border-2 bg-[#161A23] p-4 shadow-lg ${cardBorderClass}`}
                >
                  {/* Card Header */}
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#262D3D] pb-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-2xl font-black tracking-tight text-[#FF6B2C]">
                          #{order.orderNumber}
                        </span>
                        <span className="rounded-md bg-[#232938] px-2 py-0.5 text-xs font-bold text-slate-200">
                          {branchLabel}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-bold text-white">{customerName}</p>
                    </div>

                    <div className="flex flex-col items-end gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-black ${slaPillClass}`}
                      >
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        {sla.label}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#2E374B] bg-[#0B0D11] px-2 py-0.5 text-[11px] font-bold text-slate-200">
                          <KdsChannelIcon iconKey={channelMeta.iconKey} />
                          {channelMeta.label}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-black ${
                            isPickup
                              ? 'bg-sky-500/20 text-sky-200'
                              : 'bg-amber-500/20 text-amber-200'
                          }`}
                        >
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
                    </div>
                  </div>

                  {/* Items List */}
                  <div className="mt-3 flex-1 space-y-3">
                    {(order.items || []).map((item) => {
                      const parsed = summarizeOrderCustomizations(item.customizationsJson);

                      return (
                        <div
                          key={item.id}
                          className="rounded-lg border border-[#262D3D] bg-[#0E1118] p-3"
                        >
                          <p className="text-base font-black leading-snug text-white">
                            <span className="text-[#FF8A57]">{item.quantity}x</span> {item.productName}
                          </p>

                          {parsed.rollBlocks.length > 0 && (
                            <ul className="mt-1.5 space-y-1 pl-2 text-sm font-bold text-slate-100">
                              {parsed.rollBlocks.map((block) => (
                                <li key={block.groupId}>
                                  <span className="text-amber-300">{block.prefix}:</span>{' '}
                                  <span>{block.detailText}</span>
                                </li>
                              ))}
                            </ul>
                          )}

                          {parsed.modifierLines.length > 0 && (
                            <ul className="mt-1.5 space-y-0.5 pl-2 text-sm font-semibold text-sky-200">
                              {parsed.modifierLines.map((line, idx) => (
                                <li key={idx}>- {line}</li>
                              ))}
                            </ul>
                          )}

                          {parsed.includedLines.length > 0 && (
                            <p className="mt-1.5 pl-2 text-xs font-semibold text-slate-300">
                              Incluido: {parsed.includedLines.join(', ')}
                            </p>
                          )}

                          {parsed.upgradeOrLegacyLines.length > 0 && (
                            <p className="mt-1.5 pl-2 text-sm font-semibold text-amber-200">
                              {parsed.upgradeOrLegacyLines.join(', ')}
                            </p>
                          )}

                          {parsed.addonLines.length > 0 && (
                            <p className="mt-1.5 pl-2 text-xs font-bold text-emerald-300">
                              Agregados: {parsed.addonLines.join(', ')}
                            </p>
                          )}

                          {parsed.notes && (
                            <p className="mt-2 rounded border border-amber-400/50 bg-amber-500/20 px-2.5 py-1.5 text-xs font-black uppercase tracking-wide text-amber-200">
                              NOTA PLATO: {parsed.notes}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* General Notes Footer */}
                  {(order.customerNotes || deliveryNotes) && (
                    <div className="mt-3 rounded-lg border border-red-400/50 bg-red-500/20 px-3 py-2 text-xs font-bold text-red-100">
                      {order.customerNotes && <p>NOTA: {order.customerNotes}</p>}
                      {deliveryNotes && <p className="mt-0.5">REF. ENTREGA: {deliveryNotes}</p>}
                    </div>
                  )}

                  {/* Quick 1-click 80mm print action */}
                  <div className="mt-3 flex justify-end border-t border-[#262D3D] pt-3">
                    <button
                      type="button"
                      onClick={() => handleQuickPrintTicket(order)}
                      aria-label={`Imprimir comanda 80mm pedido #${order.orderNumber}`}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#2E374B] bg-[#0B0D11] px-3.5 text-xs font-bold text-slate-100 transition-colors hover:border-slate-400 hover:bg-[#1E2433]"
                    >
                      <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Imprimir 80mm</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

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
