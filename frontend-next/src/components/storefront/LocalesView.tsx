'use client';

import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Clock,
  ExternalLink,
  Lock,
  MapPin,
  PauseCircle,
  Phone,
  RefreshCw,
  Search,
  Store,
  X
} from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import { WhatsAppIcon } from '@/components/shared/BrandIcons';
import { ApiClientError } from '@/lib/api/client';
import { storeApi } from '@/lib/api/store';
import type { BranchDto, StoreStatusFullResponse } from '@/types/api';

function buildGoogleMapsHref(branch: BranchDto): string {
  if (branch.mapsUrl && branch.mapsUrl.trim()) {
    return branch.mapsUrl.trim();
  }
  const query = [branch.address, branch.commune, 'Chile'].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function buildWhatsAppHref(branch: BranchDto): string | null {
  const raw = (branch.whatsapp || branch.phone || '').trim();
  const digits = raw.replace(/\D/g, '');
  if (!digits) {
    return null;
  }
  const normalized = digits.length === 9 ? `56${digits}` : digits;
  return `https://wa.me/${normalized}`;
}

function buildTelHref(branch: BranchDto): string | null {
  const raw = (branch.phone || '').trim();
  if (!raw) {
    return null;
  }
  const compact = raw.replace(/\s+/g, '');
  return compact ? `tel:${compact}` : null;
}

export function LocalesView() {
  const { t } = useI18n();
  const searchInputId = useId();
  const communeSelectId = useId();

  const [storeData, setStoreData] = useState<StoreStatusFullResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCommune, setSelectedCommune] = useState('ALL');

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await storeApi.getStoreStatus();
      setStoreData(data);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('locales.loadError');
      setError(msg || t('locales.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const communes = useMemo(() => {
    const branches = storeData?.branches ?? [];
    const seen = new Map<string, string>();
    for (const branch of branches) {
      const raw = (branch.commune || '').trim();
      if (!raw) {
        continue;
      }
      const key = raw.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, raw);
      }
    }
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, 'es'));
  }, [storeData?.branches]);

  const filteredBranches = useMemo(() => {
    const branches = storeData?.branches ?? [];
    const needle = searchQuery.trim().toLowerCase();

    return branches.filter((branch) => {
      if (
        selectedCommune !== 'ALL' &&
        (branch.commune || '').trim().toLowerCase() !== selectedCommune.toLowerCase()
      ) {
        return false;
      }

      if (!needle) {
        return true;
      }

      return [branch.name, branch.commune, branch.address]
        .filter(Boolean)
        .some((field) => field.toLowerCase().includes(needle));
    });
  }, [searchQuery, selectedCommune, storeData?.branches]);

  const hasActiveFilters = searchQuery.trim().length > 0 || selectedCommune !== 'ALL';

  const handleClearFilters = () => {
    setSearchQuery('');
    setSelectedCommune('ALL');
  };

  return (
    <main className="mx-auto w-full max-w-[var(--container-max)] flex-1 px-4 py-6 sm:px-6 sm:py-10">
      <header className="mb-6 space-y-2 sm:mb-8">
        <div className="inline-flex items-center gap-2 rounded-full bg-[var(--color-primary)]/10 px-3 py-1 text-xs font-semibold text-[var(--color-primary-text)]">
          <Store className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('nav.ourBranches')}</span>
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-main)] sm:text-3xl">
          {t('locales.title')}
        </h1>
        <p className="max-w-2xl text-sm text-[var(--text-muted)] sm:text-base">{t('locales.subtitle')}</p>
      </header>

      <section
        aria-label={t('locales.title')}
        className="mb-6 flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)] sm:flex-row sm:items-center"
      >
        <div className="relative flex-1">
          <label htmlFor={searchInputId} className="sr-only">
            {t('locales.searchPlaceholder')}
          </label>
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            id={searchInputId}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('locales.searchPlaceholder')}
            className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2.5 pl-10 pr-11 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)] focus:outline-none"
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={t('common.clear')}
              className="absolute right-1 top-1/2 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] transition hover:text-[var(--text-main)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {communes.length > 1 && (
          <div className="sm:w-60">
            <label htmlFor={communeSelectId} className="sr-only">
              {t('locales.allCommunes')}
            </label>
            <select
              id={communeSelectId}
              value={selectedCommune}
              onChange={(e) => setSelectedCommune(e.target.value)}
              className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm font-medium text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
            >
              <option value="ALL">{t('locales.allCommunes')}</option>
              {communes.map((commune) => (
                <option key={commune} value={commune}>
                  {commune}
                </option>
              ))}
            </select>
          </div>
        )}
      </section>

      {loading ? (
        <div
          aria-busy="true"
          aria-label={t('common.loading')}
          className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3"
        >
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-72 animate-pulse rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5"
            >
              <div className="mb-4 h-5 w-28 rounded bg-[var(--bg-elevated)]" />
              <div className="mb-3 h-6 w-3/4 rounded bg-[var(--bg-elevated)]" />
              <div className="mb-2 h-4 w-full rounded bg-[var(--bg-elevated)]" />
              <div className="mb-6 h-4 w-2/3 rounded bg-[var(--bg-elevated)]" />
              <div className="mt-auto flex gap-2">
                <div className="h-11 flex-1 rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
                <div className="h-11 flex-1 rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex flex-col items-center justify-center gap-4 rounded-[var(--radius-lg)] border border-[var(--color-danger)]/30 bg-[var(--bg-surface)] p-8 text-center shadow-[var(--shadow-sm)]"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-danger-bg)] text-[var(--color-danger)]">
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="max-w-md text-sm font-medium text-[var(--text-main)]">{error}</p>
          <button
            type="button"
            onClick={() => void loadStatus()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 py-2.5 text-sm font-bold text-[var(--color-primary-foreground)] transition hover:bg-[var(--color-primary-hover)]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>{t('common.retry')}</span>
          </button>
        </div>
      ) : filteredBranches.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-8 text-center shadow-[var(--shadow-sm)]">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--text-muted)]">
            <Store className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold text-[var(--text-main)]">{t('locales.emptySearch')}</h2>
          <p className="max-w-md text-sm text-[var(--text-muted)]">{t('locales.emptySearchHint')}</p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="mt-2 inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-5 py-2.5 text-sm font-semibold text-[var(--text-main)] transition hover:border-[var(--color-primary)]"
            >
              {t('common.clear')}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filteredBranches.map((branch) => {
            const isBranchOpenNow = Boolean(branch.isOpen && storeData?.isOpen);
            const isPaused = !isBranchOpenNow && (!branch.isOpen || Boolean(storeData?.isManuallyPaused));
            const generalSchedule =
              storeData?.openTime && storeData?.closeTime
                ? t('locales.generalSchedulePrefix', {
                    open: storeData.openTime,
                    close: storeData.closeTime
                  })
                : '';
            const primarySchedule = branch.scheduleText?.trim() || generalSchedule;
            const mapsHref = buildGoogleMapsHref(branch);
            const whatsappHref = buildWhatsAppHref(branch);
            const telHref = buildTelHref(branch);

            return (
              <article
                key={branch.id}
                className="flex flex-col rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] transition hover:border-[var(--color-primary)]/40 hover:shadow-[var(--shadow-md)]"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-full bg-[var(--bg-elevated)] px-3 py-1 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    {branch.commune}
                  </span>

                  {isBranchOpenNow ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-success-bg)] px-3 py-1 text-xs font-bold text-[var(--color-success)]">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('locales.openNowBadge')}</span>
                    </span>
                  ) : isPaused ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-warning-bg)] px-3 py-1 text-xs font-bold text-[var(--color-warning)]">
                      <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('common.paused')}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-danger-bg)] px-3 py-1 text-xs font-bold text-[var(--color-danger)]">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('common.closed')}</span>
                    </span>
                  )}
                </div>

                <h2 className="mb-3 text-lg font-extrabold text-[var(--text-main)]">{branch.name}</h2>

                <dl className="mb-5 space-y-2.5 text-sm text-[var(--text-muted)]">
                  <div className="flex items-start gap-2.5">
                    <MapPin
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary-text)]"
                      aria-hidden="true"
                    />
                    <dd className="text-[var(--text-main)]">
                      {[branch.address, branch.commune].filter(Boolean).join(', ')}
                    </dd>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <Calendar
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]"
                      aria-hidden="true"
                    />
                    <dd>
                      <span className="font-semibold text-[var(--text-main)]">
                        {t('locales.availabilityLabel')}:
                      </span>{' '}
                      {branch.weeklyAvailability?.trim() || t('locales.weeklyDefault')}
                    </dd>
                  </div>

                  {primarySchedule && (
                    <div className="flex items-start gap-2.5">
                      <Clock
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                      <dd>
                        <div>
                          <span className="font-semibold text-[var(--text-main)]">
                            {t('locales.scheduleLabel')}:
                          </span>{' '}
                          {primarySchedule}
                        </div>
                        {branch.scheduleText?.trim() && generalSchedule && (
                          <div className="mt-0.5 text-xs text-[var(--text-muted)]">{generalSchedule}</div>
                        )}
                      </dd>
                    </div>
                  )}
                </dl>

                <div className="mt-auto flex flex-wrap gap-2.5 pt-2">
                  <a
                    href={mapsHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-bold text-[var(--text-main)] transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)]"
                  >
                    <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('locales.openMap')}</span>
                  </a>

                  {whatsappHref && (
                    <a
                      href={whatsappHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-secondary)] px-3.5 py-2 text-xs font-bold text-[var(--color-secondary-foreground)] transition hover:bg-[var(--color-secondary-hover)]"
                    >
                      <WhatsAppIcon className="h-4 w-4 shrink-0" />
                      <span>{t('locales.whatsappBranch')}</span>
                    </a>
                  )}

                  {telHref && (
                    <a
                      href={telHref}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-bold text-[var(--text-main)] transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)]"
                    >
                      <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t('locales.callBranch')}</span>
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
