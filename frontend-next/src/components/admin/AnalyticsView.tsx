'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BadgeDollarSign,
  Bike,
  Calendar,
  ClipboardCheck,
  Download,
  Info,
  RefreshCw,
  Timer
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { adminApi } from '@/lib/api/admin';
import { ApiClientError } from '@/lib/api/client';
import type { AnalyticsHistoryDto } from '@/types/api';
import { useAdminShell } from './AdminContext';
import { formatCLP } from './admin-labels';
import { AnalyticsCharts } from './AnalyticsCharts';
import { AuditLogSection } from './AuditLogSection';

export type AnalyticsPeriodMode =
  | 'today'
  | '7d'
  | 'month'
  | 'prev_month'
  | 'custom';

export type AnalyticsSectionTab = 'all' | 'analytics' | 'auditlog';

export const ANALYTICS_CSV_HEADERS = [
  'N_Orden',
  'Fecha_Hora',
  'Sucursal',
  'Cliente',
  'Telefono',
  'Modalidad',
  'Medio_Pago',
  'Estado_Pago',
  'Estado_Pedido',
  'Subtotal_CLP',
  'Descuento_CLP',
  'Delivery_CLP',
  'Total_CLP'
] as const;

const SANTIAGO_TIMEZONE = 'America/Santiago';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function getSantiagoDateString(date: Date = new Date()): string {
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: SANTIAGO_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function getSantiagoDateParts(date: Date): {
  year: number;
  month: number;
  day: number;
} {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: SANTIAGO_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(date);

    const map: Record<string, string> = {};
    for (const part of parts) {
      if (part.type !== 'literal') {
        map[part.type] = part.value;
      }
    }
    const year = Number(map.year);
    const month = Number(map.month);
    const day = Number(map.day);
    if (
      Number.isFinite(year) &&
      Number.isFinite(month) &&
      Number.isFinite(day) &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31
    ) {
      return { year, month, day };
    }
  } catch {
    // Fallback below
  }

  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate()
  };
}

export function getAnalyticsPeriodRange(
  mode: AnalyticsPeriodMode,
  customFrom?: string,
  customTo?: string,
  now: Date = new Date()
): { from: string; to: string } {
  const { year, month, day } = getSantiagoDateParts(now);
  const todayStr = getSantiagoDateString(now);

  switch (mode) {
    case 'today':
      return { from: todayStr, to: todayStr };
    case '7d': {
      const fromDate = new Date(Date.UTC(year, month - 1, day - 7, 12, 0, 0));
      return {
        from: getSantiagoDateString(fromDate),
        to: todayStr
      };
    }
    case 'month':
      return {
        from: `${year}-${pad2(month)}-01`,
        to: todayStr
      };
    case 'prev_month': {
      const prevYear = month === 1 ? year - 1 : year;
      const prevMonth = month === 1 ? 12 : month - 1;
      const lastDayPrev = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();
      return {
        from: `${prevYear}-${pad2(prevMonth)}-01`,
        to: `${prevYear}-${pad2(prevMonth)}-${pad2(lastDayPrev)}`
      };
    }
    case 'custom':
      return {
        from: customFrom?.trim() || todayStr,
        to: customTo?.trim() || todayStr
      };
  }
}

export function sanitizeCsvCell(
  value: string | number | boolean | null | undefined
): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return '0';
    }
    if (value < 0) {
      return `"${"'"}${value}"`;
    }
    return String(value);
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }

  let str = String(value);
  let firstNonCtrlIdx = 0;
  while (firstNonCtrlIdx < str.length && str.charCodeAt(firstNonCtrlIdx) <= 32) {
    firstNonCtrlIdx += 1;
  }
  const leadingChar = str.charAt(firstNonCtrlIdx);
  if (
    leadingChar === '=' ||
    leadingChar === '+' ||
    leadingChar === '-' ||
    leadingChar === '@' ||
    str.startsWith('\t') ||
    str.startsWith('\r')
  ) {
    str = `'${str}`;
  }

  if (
    str.includes('"') ||
    str.includes(';') ||
    str.includes('\n') ||
    str.includes('\r') ||
    str.startsWith("'")
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

export function buildAnalyticsCsvContent(
  rows: AnalyticsHistoryDto['exportRows']
): string {
  const lines: string[] = [ANALYTICS_CSV_HEADERS.join(';')];

  for (const row of rows) {
    const cells = [
      sanitizeCsvCell(row.orderNumber),
      sanitizeCsvCell(row.date),
      sanitizeCsvCell(row.branch),
      sanitizeCsvCell(row.customer),
      sanitizeCsvCell(row.phone),
      sanitizeCsvCell(row.deliveryType),
      sanitizeCsvCell(row.paymentMethod),
      sanitizeCsvCell(row.paymentStatus),
      sanitizeCsvCell(row.orderStatus),
      sanitizeCsvCell(row.subtotal),
      sanitizeCsvCell(row.discountTotal),
      sanitizeCsvCell(row.deliveryFee),
      sanitizeCsvCell(row.totalAmount)
    ];
    lines.push(cells.join(';'));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

const PERIOD_OPTIONS: ReadonlyArray<{ key: AnalyticsPeriodMode; label: string }> = [
  { key: 'today', label: 'Hoy' },
  { key: '7d', label: 'Últimos 7 días' },
  { key: 'month', label: 'Este Mes' },
  { key: 'prev_month', label: 'Mes Anterior' },
  { key: 'custom', label: 'Personalizado' }
];

export function AnalyticsView() {
  const { effectiveBranchId, branches, isTenantAdminUser } = useAdminShell();
  const { tenant } = useBootstrap();
  const { showToast } = useToast();

  const customFromId = useId();
  const customToId = useId();

  const initialMonthRange = useMemo(() => getAnalyticsPeriodRange('month'), []);
  const [periodMode, setPeriodMode] = useState<AnalyticsPeriodMode>('month');
  const [customFrom, setCustomFrom] = useState<string>(initialMonthRange.from);
  const [customTo, setCustomTo] = useState<string>(initialMonthRange.to);
  const [appliedRange, setAppliedRange] = useState<{ from: string; to: string }>(
    initialMonthRange
  );
  const [activeSection, setActiveSection] = useState<AnalyticsSectionTab>('all');

  const [data, setData] = useState<AnalyticsHistoryDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const requestIdRef = useRef(0);

  const fetchAnalytics = useCallback(
    async (range: { from: string; to: string }, branchId: string) => {
      const currentReqId = ++requestIdRef.current;
      setIsLoading(true);
      setError(null);

      try {
        const res = await adminApi.getAnalyticsHistory({
          from: range.from,
          to: range.to,
          branchId: branchId || undefined
        });

        if (currentReqId !== requestIdRef.current) {
          return;
        }
        setData(res);
      } catch (err) {
        if (currentReqId !== requestIdRef.current) {
          return;
        }
        const message =
          err instanceof ApiClientError
            ? err.message
            : 'No fue posible cargar las analíticas e historial operativo.';
        setError(message);
      } finally {
        if (currentReqId === requestIdRef.current) {
          setIsLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    void fetchAnalytics(appliedRange, effectiveBranchId);
  }, [appliedRange, effectiveBranchId, fetchAnalytics]);

  const handleSelectPeriod = (nextMode: AnalyticsPeriodMode) => {
    setPeriodMode(nextMode);
    if (nextMode === 'custom') {
      return;
    }
    const nextRange = getAnalyticsPeriodRange(nextMode);
    setCustomFrom(nextRange.from);
    setCustomTo(nextRange.to);
    setAppliedRange(nextRange);
  };

  const handleApplyCustomDates = () => {
    if (!customFrom || !customTo) {
      showToast('Selecciona las fechas Desde y Hasta para filtrar.', 'warning');
      return;
    }
    if (customFrom > customTo) {
      showToast('La fecha Desde no puede ser mayor que la fecha Hasta.', 'warning');
      return;
    }
    setAppliedRange({ from: customFrom, to: customTo });
  };

  const handleRefresh = () => {
    void fetchAnalytics(appliedRange, effectiveBranchId);
  };

  const handleExportCsv = () => {
    const rows = data?.exportRows ?? [];
    if (rows.length === 0) {
      showToast('No hay filas en el período seleccionado para exportar.', 'info');
      return;
    }

    const csvContent = buildAnalyticsCsvContent(rows);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const safeSlug = (tenant?.slug || 'tienda').replace(/[^a-zA-Z0-9_-]/g, '_');
    const todayStr = getSantiagoDateString();

    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = `reporte_${safeSlug}_${periodMode}_${todayStr}.csv`;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showToast('Reporte CSV / Excel descargado exitosamente.', 'success');
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const superMode = isTenantAdminUser && !effectiveBranchId;
  const activeBranchName = useMemo(() => {
    if (!effectiveBranchId) {
      return isTenantAdminUser ? 'Todas las sucursales' : 'Sucursal asignada';
    }
    const found = branches.find((b) => b.id === effectiveBranchId);
    return found ? `${found.commune || found.name}` : 'Sucursal filtrada';
  }, [branches, effectiveBranchId, isTenantAdminUser]);

  const kpis = data?.kpis;
  const exportRowsCount = data?.exportRows?.length ?? 0;
  const exportRowsLimit = data?.exportRowsLimit ?? 500;
  const auditLogs = data?.auditLogs ?? [];

  const showAnalyticsSection = activeSection === 'all' || activeSection === 'analytics';
  const showAuditLogSection = activeSection === 'all' || activeSection === 'auditlog';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Secciones de Analíticas y Auditoría"
          className="inline-flex flex-wrap items-center gap-1.5 rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-1 shadow-[var(--shadow-sm)]"
        >
          {(
            [
              { key: 'all', label: 'Todo' },
              { key: 'analytics', label: 'Analíticas' },
              { key: 'auditlog', label: `Bitácora (${auditLogs.length})` }
            ] as const
          ).map((tab) => {
            const isSelected = activeSection === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveSection(tab.key)}
                className={`inline-flex min-h-[44px] items-center rounded-[var(--radius-full)] px-4 text-xs font-bold transition-colors sm:text-sm ${
                  isSelected
                    ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="inline-flex items-center gap-2 rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-muted)]">
          <Calendar className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
          <span>
            Alcance: <strong className="text-[var(--text-main)]">{activeBranchName}</strong> ·{' '}
            <span className="tabular-nums">
              {appliedRange.from} a {appliedRange.to}
            </span>
          </span>
        </div>
      </div>

      {showAnalyticsSection && (
        <section
          aria-labelledby="analytics-filter-heading"
          className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)] sm:p-5"
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-2.5">
              <h2
                id="analytics-filter-heading"
                className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]"
              >
                Período Histórico
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                {PERIOD_OPTIONS.map((option) => {
                  const active = periodMode === option.key;
                  return (
                    <button
                      key={option.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectPeriod(option.key)}
                      className={`inline-flex min-h-[44px] items-center rounded-[var(--radius-full)] border px-4 text-xs font-semibold transition-colors sm:text-sm ${
                        active
                          ? 'border-[var(--color-secondary)] bg-[var(--color-secondary)] text-[var(--color-secondary-foreground)]'
                          : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>

              {periodMode === 'custom' && (
                <div className="mt-2 flex flex-wrap items-end gap-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)]/45 p-3">
                  <div className="space-y-1">
                    <label
                      htmlFor={customFromId}
                      className="block text-xs font-semibold text-[var(--text-muted)]"
                    >
                      Desde
                    </label>
                    <input
                      id={customFromId}
                      type="date"
                      value={customFrom}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      className="min-h-[44px] rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor={customToId}
                      className="block text-xs font-semibold text-[var(--text-muted)]"
                    >
                      Hasta
                    </label>
                    <input
                      id={customToId}
                      type="date"
                      value={customTo}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="min-h-[44px] rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyCustomDates}
                    disabled={isLoading}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-secondary)] px-4 text-sm font-semibold text-[var(--color-secondary-foreground)] transition-colors hover:bg-[var(--color-secondary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Filtrar
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleRefresh}
                disabled={isLoading}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 ${isLoading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Actualizar</span>
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={isLoading || !data}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Exportar CSV / Excel</span>
              </button>
            </div>
          </div>

          {data && exportRowsCount >= exportRowsLimit && (
            <div className="mt-3 flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-warning)]/35 bg-[var(--color-warning-bg)] px-3 py-2 text-xs font-medium text-[var(--color-warning)]">
              <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                La exportación CSV incluye los {exportRowsLimit} pedidos más recientes del período seleccionado. Acota el rango de fechas para exportar subconjuntos completos.
              </span>
            </div>
          )}
        </section>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
        >
          <div className="flex items-center gap-2.5 font-medium">
            <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/40 bg-[var(--bg-surface)] px-4 text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reintentar</span>
          </button>
        </div>
      )}

      {showAnalyticsSection && isLoading && !data && (
        <div
          role="status"
          aria-live="polite"
          className="space-y-5"
        >
          <span className="sr-only">Cargando analíticas históricas...</span>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={`kpi-skeleton-${idx}`}
                className="h-[112px] animate-pulse rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5"
              >
                <div className="h-3 w-32 rounded bg-[var(--bg-elevated)]" />
                <div className="mt-4 h-7 w-24 rounded bg-[var(--bg-elevated)]" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {[0, 1].map((idx) => (
              <div
                key={`chart-skeleton-${idx}`}
                className="h-[290px] animate-pulse rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5"
              />
            ))}
          </div>
        </div>
      )}

      {showAnalyticsSection && data && (
        <section aria-labelledby="analytics-kpis-heading" className="space-y-5">
          <h2 id="analytics-kpis-heading" className="sr-only">
            Indicadores clave de rendimiento del período
          </h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <article className="flex items-start justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
              <div className="min-w-0">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Ingresos Brutos Período
                </h3>
                <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums text-[var(--text-main)]">
                  {formatCLP(kpis?.grossRevenueCLP ?? 0)}
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Ticket promedio: {formatCLP(kpis?.averageTicketCLP ?? 0)}
                </p>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]">
                <BadgeDollarSign className="h-5 w-5" aria-hidden="true" />
              </div>
            </article>

            <article className="flex items-start justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
              <div className="min-w-0">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Recaudación Delivery
                </h3>
                <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums text-[var(--text-main)]">
                  {formatCLP(kpis?.deliveryRevenueCLP ?? 0)}
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Descuentos: {formatCLP(kpis?.discountTotalCLP ?? 0)}
                </p>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-secondary)]/12 text-[var(--color-secondary-text)]">
                <Bike className="h-5 w-5" aria-hidden="true" />
              </div>
            </article>

            <article className="flex items-start justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
              <div className="min-w-0">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Completados vs. Cancelados
                </h3>
                <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums text-[var(--text-main)]">
                  {kpis?.completedOrdersCount ?? 0} / {kpis?.cancelledOrdersCount ?? 0}
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Pedidos pagados vs. anulados/fallidos
                </p>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-success-bg)] text-[var(--color-success)]">
                <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
              </div>
            </article>

            <article className="flex items-start justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
              <div className="min-w-0">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Tiempo Promedio Cocina
                </h3>
                <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums text-[var(--text-main)]">
                  {kpis?.avgPrepMinutes ?? 28} min
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Desde pago confirmado hasta listo
                </p>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-warning-bg)] text-[var(--color-warning)]">
                <Timer className="h-5 w-5" aria-hidden="true" />
              </div>
            </article>
          </div>

          <AnalyticsCharts
            data={data}
            superMode={superMode}
            isTenantAdminUser={isTenantAdminUser}
          />
        </section>
      )}

      {showAuditLogSection && (
        <AuditLogSection
          logs={auditLogs}
          branches={branches}
          loading={isLoading}
        />
      )}
    </div>
  );
}
