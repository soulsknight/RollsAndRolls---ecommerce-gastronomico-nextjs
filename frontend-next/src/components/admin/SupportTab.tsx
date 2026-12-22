'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FilterX,
  Headphones,
  Loader2,
  MessageCircle,
  RefreshCw,
  Search
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { ApiClientError } from '@/lib/api/client';
import { supportApi } from '@/lib/api/support';
import type { PaginationMeta, SupportTicketDto } from '@/types/api';
import { useAdminShell } from './AdminContext';
import { buildWhatsAppUrl, formatSantiagoDateTime } from './admin-labels';

const SEEDED_REASONS = [
  'Consulta',
  'Eliminación de la cuenta',
  'Error en mi cobro',
  'Felicitaciones',
  'Me faltó un producto',
  'Mi pedido se demoró',
  'Modificación de la cuenta',
  'Problemas de calidad del producto',
  'Tuve otro problema'
];

const SEEDED_ORIGINS = [
  'Despacho',
  'Retiro',
  'Consumo local',
  'Plataforma de terceros',
  'Delivery Web',
  'Retiro en Local',
  'Consumo en Local',
  'App externa'
];

export function SupportTab() {
  const { tenant } = useBootstrap();
  const {
    effectiveBranchId,
    isTenantAdminUser,
    branches,
    updateSidebarCounts
  } = useAdminShell();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [reasonFilter, setReasonFilter] = useState('');
  const [originFilter, setOriginFilter] = useState('');
  const [page, setPage] = useState(1);
  const [prevEffectiveBranchId, setPrevEffectiveBranchId] = useState(effectiveBranchId);

  if (prevEffectiveBranchId !== effectiveBranchId) {
    setPrevEffectiveBranchId(effectiveBranchId);
    setPage(1);
  }

  const [tickets, setTickets] = useState<SupportTicketDto[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1
  });
  const [observedReasons, setObservedReasons] = useState<string[]>([]);
  const [observedOrigins, setObservedOrigins] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const requestIdRef = useRef(0);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedSearch) {
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput, debouncedSearch]);

  const resolvedBranchId = effectiveBranchId || (isTenantAdminUser ? branchFilter : '');

  const loadTickets = useCallback(
    async (targetPage: number) => {
      const reqId = ++requestIdRef.current;
      setLoading(true);
      setError(null);

      try {
        const res = await supportApi.getSupportTickets({
          branchId: resolvedBranchId || undefined,
          reason: reasonFilter || undefined,
          origin: originFilter || undefined,
          q: debouncedSearch || undefined,
          page: targetPage,
          limit: 25
        });

        if (reqId !== requestIdRef.current) {
          return;
        }

        const rows = Array.isArray(res.tickets) ? res.tickets : [];
        const pag = res.pagination ?? {
          page: targetPage,
          limit: 25,
          total: rows.length,
          totalPages: 1
        };

        setTickets(rows);
        setPagination(pag);

        const nextReasons = new Set<string>();
        const nextOrigins = new Set<string>();
        for (const t of rows) {
          if (t.reason) nextReasons.add(t.reason);
          if (t.orderOrigin) nextOrigins.add(t.orderOrigin);
        }
        if (nextReasons.size > 0) {
          setObservedReasons((prev) => Array.from(new Set([...prev, ...nextReasons])));
        }
        if (nextOrigins.size > 0) {
          setObservedOrigins((prev) => Array.from(new Set([...prev, ...nextOrigins])));
        }

        const hasLocalSubFilters =
          Boolean(debouncedSearch) ||
          Boolean(reasonFilter) ||
          Boolean(originFilter) ||
          (isTenantAdminUser && !effectiveBranchId && Boolean(branchFilter));

        if (!hasLocalSubFilters) {
          updateSidebarCounts({ supportTickets: pag.total });
        }
      } catch (err) {
        if (reqId !== requestIdRef.current) {
          return;
        }
        const message =
          err instanceof ApiClientError
            ? err.message
            : 'No pudimos cargar los tickets de soporte.';
        setError(message);
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [
      branchFilter,
      debouncedSearch,
      effectiveBranchId,
      isTenantAdminUser,
      originFilter,
      reasonFilter,
      resolvedBranchId,
      updateSidebarCounts
    ]
  );

  useEffect(() => {
    void loadTickets(page);
  }, [loadTickets, page]);

  const reasonOptions = useMemo(() => {
    return Array.from(new Set([...SEEDED_REASONS, ...observedReasons])).sort((a, b) =>
      a.localeCompare(b, 'es-CL')
    );
  }, [observedReasons]);

  const originOptions = useMemo(() => {
    return Array.from(new Set([...SEEDED_ORIGINS, ...observedOrigins])).sort((a, b) =>
      a.localeCompare(b, 'es-CL')
    );
  }, [observedOrigins]);

  const branchMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of branches) {
      map.set(b.id, b.commune || b.name);
    }
    return map;
  }, [branches]);

  const headingLabel = useMemo(() => {
    if (resolvedBranchId) {
      const label = branchMap.get(resolvedBranchId);
      return label
        ? `Tickets de Soporte — Sucursal ${label}`
        : 'Tickets de Soporte — Sucursal seleccionada';
    }
    return 'Tickets de Soporte y Reclamos (Todas las Sucursales)';
  }, [branchMap, resolvedBranchId]);

  const handleClearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setBranchFilter('');
    setReasonFilter('');
    setOriginFilter('');
    setPage(1);
  };

  const pageNumbers = useMemo(() => {
    const totalPages = Math.max(1, pagination.totalPages || 1);
    const items: Array<number | 'ellipsis-left' | 'ellipsis-right'> = [];
    for (let p = 1; p <= totalPages; p += 1) {
      if (p === 1 || p === totalPages || Math.abs(p - page) <= 2) {
        items.push(p);
      } else if (p === page - 3) {
        items.push('ellipsis-left');
      } else if (p === page + 3) {
        items.push('ellipsis-right');
      }
    }
    return items;
  }, [page, pagination.totalPages]);

  const showLocalBranchFilter = isTenantAdminUser && !effectiveBranchId;

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)]">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <label htmlFor="support-search-input" className="sr-only">
              Buscar tickets de soporte
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              id="support-search-input"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cliente, correo, teléfono, motivo o mensaje..."
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-9 pr-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
            />
          </div>

          {showLocalBranchFilter && (
            <div>
              <label htmlFor="support-branch-select" className="sr-only">
                Filtrar por sucursal
              </label>
              <select
                id="support-branch-select"
                value={branchFilter}
                onChange={(e) => {
                  setBranchFilter(e.target.value);
                  setPage(1);
                }}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
              >
                <option value="">Todas las sucursales</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.commune} ({b.name}){!b.isOpen ? ' · Pausada' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="support-reason-select" className="sr-only">
              Filtrar por motivo
            </label>
            <select
              id="support-reason-select"
              value={reasonFilter}
              onChange={(e) => {
                setReasonFilter(e.target.value);
                setPage(1);
              }}
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
            >
              <option value="">Todos los motivos</option>
              {reasonOptions.map((reason) => (
                <option key={reason} value={reason}>
                  {reason}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="support-origin-select" className="sr-only">
              Filtrar por origen
            </label>
            <select
              id="support-origin-select"
              value={originFilter}
              onChange={(e) => {
                setOriginFilter(e.target.value);
                setPage(1);
              }}
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
            >
              <option value="">Todos los orígenes</option>
              {originOptions.map((origin) => (
                <option key={origin} value={origin}>
                  {origin}
                </option>
              ))}
            </select>
          </div>

          <div
            className={`flex items-center gap-2 ${showLocalBranchFilter ? '' : 'lg:col-span-2 lg:justify-end'}`}
          >
            <button
              type="button"
              onClick={() => void loadTickets(page)}
              disabled={loading}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-60 lg:flex-none"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Actualizar</span>
            </button>
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-semibold text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)] lg:flex-none"
            >
              <FilterX className="h-4 w-4" aria-hidden="true" />
              <span>Limpiar</span>
            </button>
          </div>
        </div>
      </div>

      {/* Table Card */}
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
              <Headphones className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 className="text-sm font-bold text-[var(--text-main)]">{headingLabel}</h2>
          </div>

          <span className="inline-flex items-center rounded-full bg-[var(--bg-elevated)] px-3 py-1 text-xs font-bold text-[var(--text-main)]">
            {pagination.total} {pagination.total === 1 ? 'ticket' : 'tickets'}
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

        {loading && tickets.length === 0 ? (
          <div className="flex min-h-[220px] items-center justify-center p-8">
            <div className="flex items-center gap-2.5 text-sm text-[var(--text-muted)]">
              <Loader2
                className="h-5 w-5 animate-spin text-[var(--color-primary-text)]"
                aria-hidden="true"
              />
              <span>Cargando tickets de soporte...</span>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-color)] bg-[var(--bg-elevated)]/60 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="px-4 py-3">Fecha y Hora</th>
                  <th className="px-4 py-3">Sucursal</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Contacto</th>
                  <th className="px-4 py-3">Motivo</th>
                  <th className="px-4 py-3">Origen</th>
                  <th className="px-4 py-3">Mensaje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {tickets.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-[var(--text-muted)]">
                      No se encontraron tickets con los filtros aplicados.
                    </td>
                  </tr>
                ) : (
                  tickets.map((ticket) => {
                    const fullName =
                      `${ticket.firstName || ''} ${ticket.lastName || ''}`.trim() || 'Cliente';
                    const branchLabel =
                      ticket.branch?.commune ||
                      (ticket.branchId ? branchMap.get(ticket.branchId) : undefined) ||
                      'Sin sucursal';
                    const tenantBrandName = tenant.name || 'RollsAndRolls';
                    const waMessage = `Hola ${fullName}, te escribimos desde ${tenantBrandName} (${branchLabel}) en respuesta a tu solicitud de soporte (${ticket.reason}).`;
                    const waUrl = buildWhatsAppUrl(ticket.phone, waMessage);

                    return (
                      <tr
                        key={ticket.id}
                        className="align-top transition-colors hover:bg-[var(--bg-elevated)]/35"
                      >
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-[var(--text-muted)]">
                          {formatSantiagoDateTime(ticket.createdAt)}
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-main)]">
                            {branchLabel}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-semibold text-[var(--text-main)]">
                          {fullName}
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-xs font-medium text-[var(--text-main)]">{ticket.email}</p>
                          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                            {ticket.phone || '—'}
                          </p>
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-secondary)]/35 bg-[var(--color-success-bg)] px-2.5 text-xs font-semibold text-[var(--color-success)] transition-colors hover:bg-[var(--color-secondary)] hover:text-[var(--color-secondary-foreground)]"
                            >
                              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Responder WhatsApp</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex rounded-full border border-[var(--border-color)] bg-[var(--bg-main)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-main)]">
                            {ticket.reason}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-[var(--text-muted)]">
                          {ticket.orderOrigin || '—'}
                        </td>
                        <td className="max-w-sm px-4 py-3 text-xs leading-relaxed text-[var(--text-main)]">
                          <p className="whitespace-pre-wrap break-words">{ticket.message}</p>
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
                : `${pagination.total} ${pagination.total === 1 ? 'ticket' : 'tickets'}`}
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
    </div>
  );
}
