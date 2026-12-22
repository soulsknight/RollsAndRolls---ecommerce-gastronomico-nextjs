'use client';

import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Bike,
  ChevronDown,
  CreditCard,
  Headphones,
  HelpCircle,
  RefreshCw,
  Search,
  Store,
  UtensilsCrossed,
  X,
  type LucideIcon
} from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import { ApiClientError } from '@/lib/api/client';
import { storeApi } from '@/lib/api/store';
import type { FaqDto } from '@/types/api';

function getCategoryIcon(category: string): LucideIcon {
  if (/delivery|env[ií]o|despacho|reparto/i.test(category)) {
    return Bike;
  }
  if (/local|sucursal|retiro|tienda/i.test(category)) {
    return Store;
  }
  if (/producto|carta|roll|ingrediente|men[uú]/i.test(category)) {
    return UtensilsCrossed;
  }
  if (/pago|cup[oó]n|cupon|boleta|factura|precio/i.test(category)) {
    return CreditCard;
  }
  return HelpCircle;
}

export function FaqView() {
  const { t } = useI18n();
  const baseId = useId();
  const searchInputId = useId();

  const [faqs, setFaqs] = useState<FaqDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());

  const loadFaqs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await storeApi.getFaqs(false);
      const sortedActive = (res.faqs ?? [])
        .filter((f) => f && f.isActive !== false && f.question?.trim() && f.answer?.trim())
        .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));

      setFaqs(sortedActive);
      setOpenIds(sortedActive[0] ? new Set([sortedActive[0].id]) : new Set());
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('faq.loadError');
      setError(msg || t('faq.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadFaqs();
  }, [loadFaqs]);

  const groupedFaqs = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    const filtered = faqs.filter((item) => {
      if (!needle) {
        return true;
      }
      return [item.question, item.answer, item.category]
        .filter(Boolean)
        .some((text) => text.toLowerCase().includes(needle));
    });

    const groups = new Map<string, FaqDto[]>();
    for (const item of filtered) {
      const category = item.category?.trim() || t('faq.generalCategory');
      const existing = groups.get(category);
      if (existing) {
        existing.push(item);
      } else {
        groups.set(category, [item]);
      }
    }

    return Array.from(groups.entries()).map(([category, items]) => ({
      category,
      items
    }));
  }, [faqs, searchQuery, t]);

  const toggleFaq = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <main className="mx-auto w-full max-w-[900px] flex-1 px-4 py-6 sm:px-6 sm:py-10">
      <header className="mb-6 space-y-2 sm:mb-8">
        <div className="inline-flex items-center gap-2 rounded-full bg-[var(--color-primary)]/10 px-3 py-1 text-xs font-semibold text-[var(--color-primary-text)]">
          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('nav.faq')}</span>
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-main)] sm:text-3xl">
          {t('faq.title')}
        </h1>
        <p className="max-w-2xl text-sm text-[var(--text-muted)] sm:text-base">{t('faq.subtitle')}</p>
      </header>

      <section aria-label={t('faq.searchPlaceholder')} className="mb-6">
        <div className="relative">
          <label htmlFor={searchInputId} className="sr-only">
            {t('faq.searchPlaceholder')}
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
            placeholder={t('faq.searchPlaceholder')}
            className="min-h-[44px] w-full rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] py-3 pl-10 pr-11 text-sm text-[var(--text-main)] shadow-[var(--shadow-sm)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)] focus:outline-none"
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
      </section>

      {loading ? (
        <div aria-busy="true" aria-label={t('common.loading')} className="space-y-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-20 animate-pulse rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4"
            >
              <div className="mb-2 h-4 w-1/3 rounded bg-[var(--bg-elevated)]" />
              <div className="h-4 w-3/4 rounded bg-[var(--bg-elevated)]" />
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
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void loadFaqs()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 py-2.5 text-sm font-bold text-[var(--color-primary-foreground)] transition hover:bg-[var(--color-primary-hover)]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>{t('common.retry')}</span>
            </button>
            <Link
              href="/contacto"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-5 py-2.5 text-sm font-semibold text-[var(--text-main)] transition hover:border-[var(--color-primary)]"
            >
              <Headphones className="h-4 w-4" aria-hidden="true" />
              <span>{t('nav.contactUs')}</span>
            </Link>
          </div>
        </div>
      ) : groupedFaqs.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-8 text-center shadow-[var(--shadow-sm)]">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--text-muted)]">
            <HelpCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="max-w-md text-sm font-semibold text-[var(--text-main)]">{t('faq.emptyState')}</p>
          {searchQuery.trim().length > 0 && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-5 py-2.5 text-sm font-semibold text-[var(--text-main)] transition hover:border-[var(--color-primary)]"
            >
              {t('common.clear')}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          {groupedFaqs.map(({ category, items }) => {
            const CategoryIcon = getCategoryIcon(category);

            return (
              <section key={category} className="space-y-3">
                <h2 className="flex items-center gap-2.5 text-lg font-extrabold text-[var(--text-main)]">
                  <span className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-primary)]/10 text-[var(--color-primary-text)]">
                    <CategoryIcon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span>{category}</span>
                </h2>

                <div className="space-y-2.5">
                  {items.map((faq) => {
                    const isOpen = openIds.has(faq.id);
                    const buttonId = `faq-q-${baseId}-${faq.id}`;
                    const panelId = `faq-a-${baseId}-${faq.id}`;

                    return (
                      <article
                        key={faq.id}
                        className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)] transition hover:border-[var(--color-primary)]/40"
                      >
                        <h3>
                          <button
                            id={buttonId}
                            type="button"
                            aria-expanded={isOpen}
                            aria-controls={panelId}
                            title={isOpen ? t('faq.collapseQuestion') : t('faq.expandQuestion')}
                            onClick={() => toggleFaq(faq.id)}
                            className="flex min-h-[48px] w-full items-center justify-between gap-4 px-4 py-3.5 text-left text-sm font-bold text-[var(--text-main)] transition hover:bg-[var(--bg-elevated)]/40 sm:px-5 sm:text-base"
                          >
                            <span>{faq.question}</span>
                            <ChevronDown
                              className={`h-5 w-5 shrink-0 text-[var(--text-muted)] transition-transform duration-200 ${
                                isOpen ? 'rotate-180 text-[var(--color-primary-text)]' : ''
                              }`}
                              aria-hidden="true"
                            />
                          </button>
                        </h3>

                        <div
                          id={panelId}
                          role="region"
                          aria-labelledby={buttonId}
                          hidden={!isOpen}
                          className="whitespace-pre-line border-t border-[var(--border-color)]/60 px-4 pb-4 pt-3 text-sm leading-relaxed text-[var(--text-muted)] sm:px-5"
                        >
                          {faq.answer}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <aside className="mt-10 flex flex-col items-center justify-between gap-4 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 text-center shadow-[var(--shadow-sm)] sm:flex-row sm:text-left">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--color-secondary)]/12 text-[var(--color-secondary-text)]">
            <Headphones className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-bold text-[var(--text-main)] sm:text-base">{t('faq.contactCta')}</p>
        </div>

        <Link
          href="/contacto"
          className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 py-2.5 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition hover:bg-[var(--color-primary-hover)] sm:w-auto"
        >
          <span>{t('nav.contactUs')}</span>
        </Link>
      </aside>
    </main>
  );
}
