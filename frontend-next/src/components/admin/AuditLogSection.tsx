'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import {
  CheckCircle2,
  FilterX,
  Flame,
  ListChecks,
  PackageCheck,
  ScrollText,
  Search,
  ShieldAlert,
  Truck
} from 'lucide-react';
import type { AuditLogDto, BranchDto } from '@/types/api';
import { formatSantiagoDateTime } from './admin-labels';
import {
  DEFAULT_CHART_PALETTE,
  SvgDoughnutChart,
  SvgHorizontalBarChart,
  type ChartDatum
} from './AnalyticsCharts';

export const SYSTEM_AUDIT_ACTIONS: readonly string[] = [
  // Legacy 29 actions
  'PAUSE_STORE',
  'CREATE_USER',
  'RESET_PASSWORD',
  'TOGGLE_USER_STATUS',
  'CREATE_BRANCH',
  'UPDATE_BRANCH',
  'UPDATE_DELIVERY_ZONE',
  'DELETE_BRANCH',
  'CREATE_COUPON',
  'CREATE_PRODUCT',
  'UPDATE_PRODUCT',
  'TOGGLE_STOCK',
  'UPDATE_PRICE',
  'DELETE_PRODUCT',
  'CREATE_CATEGORY',
  'UPDATE_CATEGORY',
  'DELETE_CATEGORY',
  'UPDATE_CATALOG_OPTIONS',
  'UPDATE_FAQS',
  'UPDATE_POLICIES',
  'REGISTER_EXTERNAL_SALE',
  'CREATE_INSTORE_ORDER',
  'UPDATE_MANUAL_ORDER',
  'ORDER_INCIDENT',
  'UPDATE_MARKETING_CONSENT',
  'REVOKE_MARKETING_CONSENT',
  'ARSOP_DATA_EXPORT',
  'ARSOP_ACCOUNT_DELETION',
  'APPROVE_LOYALTY_BENEFIT',
  // SaaS 2.0 backend actions (catalog, modifiers, branding, integrations, auth, email, DTE)
  'ARCHIVE_PRODUCT',
  'UPLOAD_PRODUCT_MEDIA',
  'CREATE_MODIFIER_GROUP',
  'UPDATE_MODIFIER_GROUP',
  'DELETE_MODIFIER_GROUP',
  'CREATE_MODIFIER_OPTION',
  'UPDATE_MODIFIER_OPTION',
  'DELETE_MODIFIER_OPTION',
  'ASSIGN_PRODUCT_MODIFIERS',
  'ATTACH_PRODUCT_MODIFIER_GROUP',
  'DETACH_PRODUCT_MODIFIER_GROUP',
  'UPLOAD_BRANDING_MEDIA',
  'UPSERT_INTEGRATION',
  'DELETE_INTEGRATION',
  'TEST_EMAIL_DELIVERY',
  'RESEND_ORDER_EMAIL',
  'EMIT_DTE',
  'RETRY_DTE',
  'LOGIN_LOCKED_ATTEMPT',
  'LOGIN_FAILED',
  'ACCOUNT_LOCKED',
  'PASSWORD_RESET_REQUESTED',
  'PASSWORD_RESET_COMPLETED',
  'PASSWORD_CHANGE_FAILED',
  'PASSWORD_CHANGED',
  'DELETE_COUPON',
  'UPDATE_STORE_SETTINGS',
  'UPDATE_BRANDING',
  'UPDATE_MODULES',
  'UPLOAD_MEDIA'
];

const SYSTEM_AUDIT_ACTIONS_SET = new Set<string>(SYSTEM_AUDIT_ACTIONS);

export const ORDER_STATUS_KEYWORDS = [
  'RECEIVED',
  'COOKING',
  'READY',
  'ON_WAY',
  'DELIVERED',
  'PENDING',
  'CANCELLED'
] as const;

export type OrderStatusKeyword = (typeof ORDER_STATUS_KEYWORDS)[number];

export type AuditStatusFilterKey =
  | 'ALL'
  | 'COOKING'
  | 'READY'
  | 'ON_WAY'
  | 'DELIVERED'
  | 'SYSTEM';

export type AuditLogCategory = Exclude<AuditStatusFilterKey, 'ALL'> | 'OTHER';

export interface AuditStatusCounts {
  ALL: number;
  COOKING: number;
  READY: number;
  ON_WAY: number;
  DELIVERED: number;
  SYSTEM: number;
}

export interface AuditLogFilterState {
  status: AuditStatusFilterKey;
  dateMode: '' | 'today' | '7d';
  dateFrom: string;
  dateTo: string;
  branch: string;
  user: string;
  action: string;
  search: string;
}

export interface AuditDetailToken {
  text: string;
  keyword: OrderStatusKeyword | null;
}

export const INITIAL_AUDIT_LOG_FILTERS: AuditLogFilterState = {
  status: 'ALL',
  dateMode: '',
  dateFrom: '',
  dateTo: '',
  branch: '',
  user: '',
  action: '',
  search: ''
};

function getSantiagoYmd(date: Date): string {
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Santiago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function getAuditLogCategory(
  log: Pick<AuditLogDto, 'action' | 'details'>
): AuditLogCategory {
  const upperAction = (log.action || '').trim().toUpperCase();
  const upperDetails = (log.details || '').toUpperCase();

  if (upperAction === 'UPDATE_ORDER_STATUS') {
    const transitionMatches = Array.from(
      upperDetails.matchAll(
        /(?:\bA\s+|->\s*|→\s*)(RECEIVED|COOKING|READY|ON_WAY|DELIVERED|PENDING|CANCELLED)\b/g
      )
    );
    const lastTransition = transitionMatches[transitionMatches.length - 1]?.[1];
    let targetStatus = lastTransition;

    if (!targetStatus) {
      const keywordMatches = upperDetails.match(
        /\b(RECEIVED|COOKING|READY|ON_WAY|DELIVERED|PENDING|CANCELLED)\b/g
      );
      targetStatus = keywordMatches
        ? keywordMatches[keywordMatches.length - 1]
        : undefined;
    }

    if (
      targetStatus === 'COOKING' ||
      targetStatus === 'READY' ||
      targetStatus === 'ON_WAY' ||
      targetStatus === 'DELIVERED'
    ) {
      return targetStatus;
    }
    return 'OTHER';
  }

  if (SYSTEM_AUDIT_ACTIONS_SET.has(upperAction)) {
    return 'SYSTEM';
  }

  return 'OTHER';
}

export function computeAuditStatusCounts(
  logs: ReadonlyArray<AuditLogDto>
): AuditStatusCounts {
  const counts: AuditStatusCounts = {
    ALL: logs.length,
    COOKING: 0,
    READY: 0,
    ON_WAY: 0,
    DELIVERED: 0,
    SYSTEM: 0
  };

  for (const log of logs) {
    const category = getAuditLogCategory(log);
    if (category !== 'OTHER') {
      counts[category] += 1;
    }
  }

  return counts;
}

export function filterAuditLogs(
  logs: ReadonlyArray<AuditLogDto>,
  filters: AuditLogFilterState,
  now: Date = new Date()
): AuditLogDto[] {
  const todaySantiago = getSantiagoYmd(now);
  const sevenDaysAgoMs = now.getTime() - 7 * 86_400_000;
  const fromMs = filters.dateFrom ? new Date(filters.dateFrom).getTime() : NaN;
  const toMs = filters.dateTo ? new Date(filters.dateTo).getTime() : NaN;
  const query = filters.search.trim().toLowerCase();

  return logs.filter((log) => {
    if (filters.status !== 'ALL') {
      if (getAuditLogCategory(log) !== filters.status) {
        return false;
      }
    }

    if (filters.branch) {
      const logBranch = (log.branchCommune || 'Global').trim() || 'Global';
      if (logBranch !== filters.branch) {
        return false;
      }
    }

    if (filters.user && log.userEmail !== filters.user) {
      return false;
    }

    if (filters.action && log.action !== filters.action) {
      return false;
    }

    if (query) {
      const haystack = `${log.details || ''} ${log.action || ''} ${log.userEmail || ''} ${
        log.branchCommune || ''
      }`.toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }

    const createdDate = new Date(log.createdAt);
    const createdMs = createdDate.getTime();

    if (filters.dateMode === 'today') {
      if (getSantiagoYmd(createdDate) !== todaySantiago) {
        return false;
      }
    } else if (filters.dateMode === '7d') {
      if (Number.isNaN(createdMs) || createdMs < sevenDaysAgoMs) {
        return false;
      }
    }

    if (filters.dateFrom && !Number.isNaN(fromMs)) {
      if (Number.isNaN(createdMs) || createdMs < fromMs) {
        return false;
      }
    }

    if (filters.dateTo && !Number.isNaN(toMs)) {
      if (Number.isNaN(createdMs) || createdMs > toMs) {
        return false;
      }
    }

    return true;
  });
}

export function aggregateAuditActions(logs: ReadonlyArray<AuditLogDto>): ChartDatum[] {
  const counts = new Map<string, number>();
  for (const log of logs) {
    const key = (log.action || 'OTRO').trim() || 'OTRO';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([label, value], index) => ({
      id: `audit-action-${label}`,
      label,
      value,
      color: DEFAULT_CHART_PALETTE[index % DEFAULT_CHART_PALETTE.length]
    }));
}

export function aggregateAuditBranches(logs: ReadonlyArray<AuditLogDto>): ChartDatum[] {
  const counts = new Map<string, number>();
  for (const log of logs) {
    const key = (log.branchCommune || 'Global').trim() || 'Global';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({
      id: `audit-branch-${label}`,
      label,
      value,
      color: 'var(--color-secondary-light)'
    }));
}

const STATUS_KEYWORD_SET = new Set<string>(ORDER_STATUS_KEYWORDS);

export function tokenizeAuditDetails(details: string): AuditDetailToken[] {
  if (!details) {
    return [];
  }
  const parts = details.split(/\b(RECEIVED|COOKING|READY|ON_WAY|DELIVERED|PENDING|CANCELLED)\b/g);
  return parts
    .filter((part) => part.length > 0)
    .map((part) => ({
      text: part,
      keyword: STATUS_KEYWORD_SET.has(part) ? (part as OrderStatusKeyword) : null
    }));
}

function getKeywordBadgeClass(keyword: OrderStatusKeyword): string {
  switch (keyword) {
    case 'COOKING':
      return 'border-[var(--color-primary)]/35 bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]';
    case 'READY':
    case 'DELIVERED':
      return 'border-[var(--color-success)]/35 bg-[var(--color-success-bg)] text-[var(--color-success)]';
    case 'ON_WAY':
      return 'border-[var(--color-secondary)]/35 bg-[var(--color-secondary)]/12 text-[var(--color-secondary-text)]';
    case 'RECEIVED':
    case 'PENDING':
      return 'border-[var(--color-warning)]/35 bg-[var(--color-warning-bg)] text-[var(--color-warning)]';
    case 'CANCELLED':
      return 'border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] text-[var(--color-danger)]';
  }
}

export interface AuditLogSectionProps {
  logs: AuditLogDto[];
  branches: BranchDto[];
  loading?: boolean;
}

export function AuditLogSection({
  logs,
  branches,
  loading = false
}: AuditLogSectionProps) {
  const dateFromId = useId();
  const dateToId = useId();
  const branchSelectId = useId();
  const userSelectId = useId();
  const actionSelectId = useId();
  const searchInputId = useId();

  const [filters, setFilters] = useState<AuditLogFilterState>(INITIAL_AUDIT_LOG_FILTERS);
  const [searchInput, setSearchInput] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((prev) =>
        prev.search === searchInput ? prev : { ...prev, search: searchInput }
      );
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const statusCounts = useMemo(() => computeAuditStatusCounts(logs), [logs]);

  const branchOptions = useMemo(() => {
    const set = new Set<string>();
    for (const branch of branches) {
      const label = (branch.commune || branch.name || '').trim();
      if (label) {
        set.add(label);
      }
    }
    for (const log of logs) {
      const label = (log.branchCommune || 'Global').trim();
      if (label) {
        set.add(label);
      }
    }
    if (filters.branch) {
      set.add(filters.branch);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es-CL'));
  }, [branches, logs, filters.branch]);

  const userOptions = useMemo(() => {
    const set = new Set<string>();
    for (const log of logs) {
      if (log.userEmail) {
        set.add(log.userEmail);
      }
    }
    if (filters.user) {
      set.add(filters.user);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es-CL'));
  }, [logs, filters.user]);

  const actionOptions = useMemo(() => {
    const set = new Set<string>();
    for (const log of logs) {
      if (log.action) {
        set.add(log.action);
      }
    }
    if (filters.action) {
      set.add(filters.action);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es-CL'));
  }, [logs, filters.action]);

  const filteredLogs = useMemo(() => filterAuditLogs(logs, filters), [logs, filters]);
  const actionChartData = useMemo(
    () => aggregateAuditActions(filteredLogs),
    [filteredLogs]
  );
  const branchChartData = useMemo(
    () => aggregateAuditBranches(filteredLogs),
    [filteredLogs]
  );

  const hasActiveFilters =
    filters.status !== 'ALL' ||
    filters.dateMode !== '' ||
    filters.dateFrom !== '' ||
    filters.dateTo !== '' ||
    filters.branch !== '' ||
    filters.user !== '' ||
    filters.action !== '' ||
    searchInput.trim() !== '';

  const handleClearFilters = () => {
    setSearchInput('');
    setFilters(INITIAL_AUDIT_LOG_FILTERS);
  };

  const quickStatusCards: Array<{
    key: AuditStatusFilterKey;
    label: string;
    count: number;
    icon: React.ReactNode;
    accentClass: string;
  }> = [
    {
      key: 'ALL',
      label: 'Todos',
      count: statusCounts.ALL,
      icon: <ListChecks className="h-4 w-4 shrink-0" aria-hidden="true" />,
      accentClass: 'text-[var(--text-main)]'
    },
    {
      key: 'COOKING',
      label: 'En Cocina',
      count: statusCounts.COOKING,
      icon: <Flame className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]" aria-hidden="true" />,
      accentClass: 'text-[var(--color-primary-text)]'
    },
    {
      key: 'READY',
      label: 'Listo',
      count: statusCounts.READY,
      icon: <PackageCheck className="h-4 w-4 shrink-0 text-[var(--color-success)]" aria-hidden="true" />,
      accentClass: 'text-[var(--color-success)]'
    },
    {
      key: 'ON_WAY',
      label: 'En Camino',
      count: statusCounts.ON_WAY,
      icon: <Truck className="h-4 w-4 shrink-0 text-[var(--color-secondary-text)]" aria-hidden="true" />,
      accentClass: 'text-[var(--color-secondary-text)]'
    },
    {
      key: 'DELIVERED',
      label: 'Entregado',
      count: statusCounts.DELIVERED,
      icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-success)]" aria-hidden="true" />,
      accentClass: 'text-[var(--color-success)]'
    },
    {
      key: 'SYSTEM',
      label: 'Sistema/Seguridad',
      count: statusCounts.SYSTEM,
      icon: <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--color-warning)]" aria-hidden="true" />,
      accentClass: 'text-[var(--color-warning)]'
    }
  ];

  return (
    <section
      aria-labelledby="auditlog-section-heading"
      className="space-y-5"
    >
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <SvgDoughnutChart
          title="Distribución de Acciones de Auditoría"
          subtitle="Proporción de eventos según filtros aplicados"
          items={actionChartData}
          isCurrency={false}
          centerLabel="Eventos"
          emptyMessage="Sin eventos de auditoría para graficar con los filtros actuales."
        />

        <SvgHorizontalBarChart
          title="Eventos de Auditoría por Sucursal"
          subtitle="Actividad operativa y administrativa por local"
          items={branchChartData}
          isCurrency={false}
          barColor="var(--color-secondary-light)"
          emptyMessage="Sin eventos por sucursal para los filtros actuales."
        />
      </div>

      <div className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2
              id="auditlog-section-heading"
              className="flex items-center gap-2 text-base font-bold text-[var(--text-main)] sm:text-lg"
            >
              <ScrollText className="h-5 w-5 shrink-0 text-[var(--color-primary-text)]" aria-hidden="true" />
              <span>Bitácora de Auditoría Operativa (AuditLog)</span>
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)] sm:text-sm">
              Registro cronológico inmutable de pausas de tienda, cambios de stock local, ajustes de precios y gestión de usuarios.
            </p>
          </div>
          <div className="rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-elevated)]/60 px-3 py-1 text-xs font-semibold text-[var(--text-muted)]">
            Mostrando <span className="font-bold text-[var(--text-main)]">{filteredLogs.length}</span> de{' '}
            <span className="font-bold text-[var(--text-main)]">{logs.length}</span> eventos
            {logs.length >= 60 ? ' (máx. 60 más recientes)' : ''}
          </div>
        </div>

        <div
          role="group"
          aria-label="Filtros rápidos por estado de bitácora"
          className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6"
        >
          {quickStatusCards.map((card) => {
            const isActive = filters.status === card.key;
            return (
              <button
                key={card.key}
                type="button"
                aria-pressed={isActive}
                onClick={() =>
                  setFilters((prev) => ({
                    ...prev,
                    status: card.key
                  }))
                }
                className={`flex min-h-[60px] flex-col justify-between rounded-[var(--radius-md)] border px-3 py-2.5 text-left transition-colors ${
                  isActive
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 shadow-[var(--shadow-sm)]'
                    : 'border-[var(--border-color)] bg-[var(--bg-elevated)]/40 hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <span className="flex items-center justify-between gap-1.5 text-xs font-semibold text-[var(--text-muted)]">
                  <span className="truncate">{card.label}</span>
                  {card.icon}
                </span>
                <span className={`mt-1 text-lg font-extrabold tabular-nums ${card.accentClass}`}>
                  {card.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)]/45 p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            <div className="space-y-1.5 xl:col-span-2">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Fecha y Hora
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { key: '', label: 'Todo' },
                    { key: 'today', label: 'Hoy' },
                    { key: '7d', label: '7 días' }
                  ] as const
                ).map((pill) => {
                  const active = filters.dateMode === pill.key;
                  return (
                    <button
                      key={pill.label}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setFilters((prev) => ({
                          ...prev,
                          dateMode: pill.key
                        }))
                      }
                      className={`inline-flex min-h-[44px] items-center rounded-[var(--radius-full)] border px-3.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[var(--color-secondary)] bg-[var(--color-secondary)] text-[var(--color-secondary-foreground)]'
                          : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
                <div className="flex flex-1 flex-wrap items-center gap-2">
                  <label htmlFor={dateFromId} className="sr-only">
                    Fecha y hora desde
                  </label>
                  <input
                    id={dateFromId}
                    type="datetime-local"
                    aria-label="Fecha y hora desde"
                    value={filters.dateFrom}
                    onChange={(e) =>
                      setFilters((prev) => ({
                        ...prev,
                        dateFrom: e.target.value
                      }))
                    }
                    className="min-h-[44px] min-w-[160px] flex-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-main)] focus:border-[var(--color-primary)]"
                  />
                  <label htmlFor={dateToId} className="sr-only">
                    Fecha y hora hasta
                  </label>
                  <input
                    id={dateToId}
                    type="datetime-local"
                    aria-label="Fecha y hora hasta"
                    value={filters.dateTo}
                    onChange={(e) =>
                      setFilters((prev) => ({
                        ...prev,
                        dateTo: e.target.value
                      }))
                    }
                    className="min-h-[44px] min-w-[160px] flex-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-main)] focus:border-[var(--color-primary)]"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={branchSelectId}
                className="block text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]"
              >
                Sucursal
              </label>
              <select
                id={branchSelectId}
                value={filters.branch}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    branch: e.target.value
                  }))
                }
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
              >
                <option value="">Todas</option>
                {branchOptions.map((commune) => (
                  <option key={commune} value={commune}>
                    {commune}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={userSelectId}
                className="block text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]"
              >
                Usuario
              </label>
              <select
                id={userSelectId}
                value={filters.user}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    user: e.target.value
                  }))
                }
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
              >
                <option value="">Todos</option>
                {userOptions.map((email) => (
                  <option key={email} value={email}>
                    {email}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={actionSelectId}
                className="block text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]"
              >
                Tipo de Acción
              </label>
              <select
                id={actionSelectId}
                value={filters.action}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    action: e.target.value
                  }))
                }
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
              >
                <option value="">Todas</option>
                {actionOptions.map((action) => (
                  <option key={action} value={action}>
                    {action}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label
                htmlFor={searchInputId}
                className="block text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]"
              >
                Buscar (ej: #18, pausa, stock)
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  id={searchInputId}
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Buscar en detalle, acción o usuario..."
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] pl-9 pr-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)]"
                />
              </div>
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={handleClearFilters}
                disabled={!hasActiveFilters}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <FilterX className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Limpiar filtros</span>
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-color)]">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-color)] bg-[var(--bg-elevated)]/65 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <th scope="col" className="px-4 py-3">
                  Fecha y Hora
                </th>
                <th scope="col" className="px-4 py-3">
                  Sucursal
                </th>
                <th scope="col" className="px-4 py-3">
                  Usuario
                </th>
                <th scope="col" className="px-4 py-3">
                  Acción
                </th>
                <th scope="col" className="px-4 py-3">
                  Detalle del Evento
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {loading && logs.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-sm text-[var(--text-muted)]"
                  >
                    Cargando registros de auditoría...
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-10 text-center text-sm text-[var(--text-muted)]"
                  >
                    Aún no hay eventos registrados en la bitácora para este filtro.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => {
                  const isSystemAction = SYSTEM_AUDIT_ACTIONS_SET.has(
                    (log.action || '').trim().toUpperCase()
                  );
                  const tokens = tokenizeAuditDetails(log.details || '');
                  const formattedDate = formatSantiagoDateTime(log.createdAt) || log.createdAt;

                  return (
                    <tr
                      key={log.id}
                      className="bg-[var(--bg-surface)] transition-colors hover:bg-[var(--bg-elevated)]/40"
                    >
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-medium tabular-nums text-[var(--text-muted)]">
                        {formattedDate}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="inline-flex items-center rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-main)]">
                          {log.branchCommune || 'Global'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-medium text-[var(--text-main)]">
                        {log.userEmail}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {isSystemAction ? (
                          <span className="inline-flex items-center rounded-[var(--radius-full)] border border-[var(--color-warning)]/35 bg-[var(--color-warning-bg)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--color-warning)]">
                            {log.action}
                          </span>
                        ) : (
                          <span className="text-xs font-bold text-[var(--color-primary-text)]">
                            {log.action}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs leading-relaxed text-[var(--text-main)]">
                        {tokens.length > 0 ? (
                          tokens.map((token, idx) =>
                            token.keyword ? (
                              <span
                                key={`${log.id}-tok-${idx}`}
                                className={`mx-0.5 inline-flex items-center rounded-[var(--radius-full)] border px-2 py-0.5 text-[11px] font-bold ${getKeywordBadgeClass(
                                  token.keyword
                                )}`}
                              >
                                {token.keyword}
                              </span>
                            ) : (
                              <span key={`${log.id}-tok-${idx}`}>{token.text}</span>
                            )
                          )
                        ) : (
                          <span>{log.details}</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
