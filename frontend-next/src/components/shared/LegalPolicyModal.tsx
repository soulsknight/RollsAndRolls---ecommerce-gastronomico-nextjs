'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Scale, X } from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import { storeApi } from '@/lib/api/store';
import type { PolicyDto } from '@/types/api';

export interface LegalPolicyModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPolicyKey?: string;
  policies?: PolicyDto[];
}

type PolicyBlock =
  { kind: 'heading'; text: string } | { kind: 'paragraph'; text: string } | { kind: 'list'; items: string[] };

const FALLBACK_POLICIES: PolicyDto[] = [
  {
    id: 'fallback-terms',
    slug: 'terms',
    title: 'Términos y Condiciones',
    summary: 'Condiciones de compra, despacho y retiro vigentes.',
    content:
      '1. Alcance del servicio\nLos pedidos realizados a través de la tienda online quedan sujetos a disponibilidad de stock y cobertura de cada sucursal.\n\n2. Medios de pago\nLos pagos se procesan mediante pasarelas certificadas y cifrado TLS.',
    isActive: true,
    sortOrder: 1,
    updatedAt: new Date(0).toISOString()
  },
  {
    id: 'fallback-privacy',
    slug: 'privacy',
    title: 'Política de Privacidad',
    summary: 'Tratamiento de datos personales conforme a la Ley 21.719.',
    content:
      '1. Datos recopilados\nSolo utilizamos tus datos de contacto y dirección para gestionar tus pedidos, emitir documentos tributarios y brindar soporte.\n\n2. Derechos ARSOP\nPuedes consultar, exportar o eliminar tu cuenta desde la sección Mi Perfil.',
    isActive: true,
    sortOrder: 2,
    updatedAt: new Date(0).toISOString()
  }
];

function parsePolicyBlocks(content: string): PolicyBlock[] {
  const rawBlocks = content
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  const blocks: PolicyBlock[] = [];

  for (const block of rawBlocks) {
    const lines = block
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      continue;
    }

    const firstLine = lines[0] ?? '';
    if (/^\d+\.\s+/.test(firstLine) && lines.length === 1) {
      blocks.push({ kind: 'heading', text: firstLine });
      continue;
    }

    if (/^\d+\.\s+/.test(firstLine) && lines.length > 1) {
      blocks.push({ kind: 'heading', text: firstLine });
      const rest = lines.slice(1);
      if (rest.every((l) => l.startsWith('- '))) {
        blocks.push({ kind: 'list', items: rest.map((l) => l.slice(2).trim()) });
      } else {
        blocks.push({ kind: 'paragraph', text: rest.join(' ') });
      }
      continue;
    }

    if (lines.every((l) => l.startsWith('- '))) {
      blocks.push({ kind: 'list', items: lines.map((l) => l.slice(2).trim()) });
      continue;
    }

    blocks.push({ kind: 'paragraph', text: lines.join(' ') });
  }

  return blocks;
}

export function LegalPolicyModal({
  isOpen,
  onClose,
  initialPolicyKey,
  policies: externalPolicies
}: LegalPolicyModalProps) {
  const { t, formatDate } = useI18n();
  const [fetchedPolicies, setFetchedPolicies] = useState<PolicyDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedSlug, setSelectedSlug] = useState<string>('');

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  const activePolicies = useMemo(() => {
    const source =
      externalPolicies && externalPolicies.length > 0
        ? externalPolicies
        : fetchedPolicies.length > 0
          ? fetchedPolicies
          : FALLBACK_POLICIES;
    return source.filter((p) => p.isActive !== false);
  }, [externalPolicies, fetchedPolicies]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    lastFocusedRef.current = document.activeElement as HTMLElement | null;

    if (!externalPolicies || externalPolicies.length === 0) {
      setLoading(true);
      void storeApi
        .getPolicies(false)
        .then((res) => {
          if (Array.isArray(res.policies) && res.policies.length > 0) {
            setFetchedPolicies(res.policies);
          }
        })
        .catch(() => {
          // Keep fallback policies on offline failure
        })
        .finally(() => {
          setLoading(false);
        });
    }

    closeBtnRef.current?.focus();
    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 20);

    return () => {
      window.clearTimeout(focusTimer);
      lastFocusedRef.current?.focus?.();
    };
  }, [isOpen, externalPolicies]);

  useEffect(() => {
    if (!isOpen || activePolicies.length === 0) {
      return;
    }
    if (initialPolicyKey) {
      const matched = activePolicies.find(
        (p) => p.slug.toLowerCase() === initialPolicyKey.toLowerCase() || p.id === initialPolicyKey
      );
      if (matched) {
        setSelectedSlug(matched.slug);
        return;
      }
    }
    if (!selectedSlug || !activePolicies.some((p) => p.slug === selectedSlug)) {
      setSelectedSlug(activePolicies[0]?.slug || '');
    }
  }, [isOpen, activePolicies, initialPolicyKey, selectedSlug]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) {
          return;
        }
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
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const currentPolicy =
    activePolicies.find((p) => p.slug === selectedSlug) || activePolicies[0] || FALLBACK_POLICIES[0];
  const parsedBlocks = currentPolicy ? parsePolicyBlocks(currentPolicy.content) : [];

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-policy-modal-title"
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Scale className="h-5 w-5 shrink-0 text-[var(--color-primary-text)]" aria-hidden="true" />
            <h2 id="legal-policy-modal-title" className="text-lg font-bold">
              {t('policies.modalTitle')}
            </h2>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={t('policies.closeLabel')}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="border-b border-[var(--border-color)] bg-[var(--bg-elevated)]/60 px-5 py-3">
          <label
            htmlFor="legal-policy-select"
            className="mb-1 block text-xs font-semibold text-[var(--text-muted)]"
          >
            {t('policies.selectLabel')}
          </label>
          <select
            id="legal-policy-select"
            value={currentPolicy?.slug || ''}
            onChange={(e) => setSelectedSlug(e.target.value)}
            className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-main)]"
          >
            {activePolicies.map((policy) => (
              <option key={policy.slug} value={policy.slug}>
                {policy.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm leading-relaxed">
          {loading ? (
            <p className="text-[var(--text-muted)]">{t('common.loading')}</p>
          ) : currentPolicy ? (
            <>
              <div>
                <h3 className="text-base font-bold text-[var(--text-main)]">{currentPolicy.title}</h3>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  {currentPolicy.summary || t('policies.defaultSummary')}
                </p>
                {currentPolicy.updatedAt && (
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    {t('policies.lastUpdated', { date: formatDate(currentPolicy.updatedAt) })}
                  </p>
                )}
              </div>

              <div className="space-y-3">
                {parsedBlocks.map((block, index) => {
                  if (block.kind === 'heading') {
                    return (
                      <h4 key={index} className="pt-1 text-sm font-bold text-[var(--text-main)]">
                        {block.text}
                      </h4>
                    );
                  }
                  if (block.kind === 'list') {
                    return (
                      <ul key={index} className="list-disc space-y-1 pl-5 text-[var(--text-muted)]">
                        {block.items.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    );
                  }
                  return (
                    <p key={index} className="text-[var(--text-muted)]">
                      {block.text}
                    </p>
                  );
                })}
              </div>
            </>
          ) : (
            <p className="text-[var(--color-danger)]">{t('policies.loadError')}</p>
          )}
        </div>

        <div className="flex justify-end border-t border-[var(--border-color)] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)]"
          >
            {t('policies.understood')}
          </button>
        </div>
      </div>
    </div>
  );
}
