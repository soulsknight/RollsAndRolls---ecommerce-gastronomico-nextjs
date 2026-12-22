'use client';

import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Edit3,
  Loader2,
  Plus,
  Save,
  Scale,
  Search,
  Trash2,
  X
} from 'lucide-react';
import { useToast } from '@/components/providers/ToastProvider';
import { ApiClientError } from '@/lib/api/client';
import { storeApi } from '@/lib/api/store';
import type { PolicyDto } from '@/types/api';
import { formatSantiagoDateTime } from './admin-labels';

type PolicyStatusFilter = 'Todas' | 'Activas' | 'Inactivas';

export function LegalPoliciesCmsPanel() {
  const { showToast } = useToast();

  const titleId = useId();
  const slugId = useId();
  const summaryId = useId();
  const contentId = useId();
  const activeId = useId();
  const searchId = useId();

  const [policies, setPolicies] = useState<PolicyDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<PolicyStatusFilter>('Todas');
  const [searchQuery, setSearchQuery] = useState('');

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formSlug, setFormSlug] = useState('');
  const [formSummary, setFormSummary] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formActive, setFormActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadPolicies = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await storeApi.getPolicies(true);
      const sorted = [...(res.policies ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
      setPolicies(sorted);
    } catch (err) {
      setLoadError(
        err instanceof ApiClientError ? err.message : 'No se pudieron cargar las políticas legales.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPolicies();
  }, [loadPolicies]);

  const activeCount = useMemo(() => policies.filter((p) => p.isActive).length, [policies]);

  const isFiltered = statusFilter !== 'Todas' || searchQuery.trim().length > 0;

  const filteredPolicies = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return policies.filter((policy) => {
      if (statusFilter === 'Activas' && !policy.isActive) {
        return false;
      }
      if (statusFilter === 'Inactivas' && policy.isActive) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        policy.title.toLowerCase().includes(query) ||
        policy.slug.toLowerCase().includes(query) ||
        policy.summary.toLowerCase().includes(query) ||
        policy.content.toLowerCase().includes(query)
      );
    });
  }, [policies, statusFilter, searchQuery]);

  const persistPolicies = async (nextList: PolicyDto[], successMessage: string) => {
    const reindexed = nextList.map((item, idx) => ({
      ...item,
      sortOrder: idx + 1
    }));
    setIsSaving(true);
    try {
      const res = await storeApi.savePolicies(reindexed);
      const saved = [...(res.policies ?? reindexed)].sort((a, b) => a.sortOrder - b.sortOrder);
      setPolicies(saved);
      showToast(successMessage, 'success');
      return true;
    } catch (err) {
      showToast(
        err instanceof ApiClientError ? err.message : 'No se pudieron guardar las políticas legales.',
        'error'
      );
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const openNewEditor = () => {
    setEditingId(null);
    setFormTitle('');
    setFormSlug('');
    setFormSummary('');
    setFormContent('');
    setFormActive(true);
    setFormError(null);
    setConfirmDeleteId(null);
    setIsEditorOpen(true);
  };

  const openEditEditor = (policy: PolicyDto) => {
    setEditingId(policy.id);
    setFormTitle(policy.title);
    setFormSlug(policy.slug);
    setFormSummary(policy.summary);
    setFormContent(policy.content);
    setFormActive(policy.isActive);
    setFormError(null);
    setConfirmDeleteId(null);
    setIsEditorOpen(true);
  };

  const closeEditor = () => {
    setIsEditorOpen(false);
    setEditingId(null);
    setFormError(null);
    setConfirmDeleteId(null);
  };

  const handleSaveForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const trimmedTitle = formTitle.trim();
    const trimmedSlug = formSlug.trim();
    const trimmedSummary = formSummary.trim();
    const trimmedContent = formContent.trim();

    if (!trimmedTitle) {
      setFormError('El título del documento es obligatorio.');
      return;
    }
    if (!trimmedContent) {
      setFormError('El contenido legal es obligatorio.');
      return;
    }

    const nowIso = new Date().toISOString();
    let nextList: PolicyDto[];
    if (editingId) {
      nextList = policies.map((item) =>
        item.id === editingId
          ? {
              ...item,
              title: trimmedTitle,
              slug: trimmedSlug,
              summary: trimmedSummary,
              content: trimmedContent,
              isActive: formActive,
              updatedAt: nowIso
            }
          : item
      );
    } else {
      const newPolicy: PolicyDto = {
        id: `policy-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        slug: trimmedSlug,
        title: trimmedTitle,
        summary: trimmedSummary,
        content: trimmedContent,
        isActive: formActive,
        sortOrder: policies.length + 1,
        updatedAt: nowIso
      };
      nextList = [...policies, newPolicy];
    }

    const ok = await persistPolicies(
      nextList,
      editingId ? 'Política legal actualizada.' : 'Política legal creada.'
    );
    if (ok) {
      closeEditor();
    }
  };

  const handleMove = async (index: number, direction: 'up' | 'down') => {
    if (isFiltered || isSaving) {
      return;
    }
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= policies.length) {
      return;
    }
    const currentItem = policies[index];
    const targetItem = policies[targetIndex];
    if (!currentItem || !targetItem) {
      return;
    }
    const next = [...policies];
    next[index] = targetItem;
    next[targetIndex] = currentItem;
    await persistPolicies(next, 'Orden de políticas actualizado.');
  };

  const handleToggleActive = async (policy: PolicyDto) => {
    if (isSaving) {
      return;
    }
    const nowIso = new Date().toISOString();
    const next = policies.map((item) =>
      item.id === policy.id ? { ...item, isActive: !item.isActive, updatedAt: nowIso } : item
    );
    await persistPolicies(
      next,
      policy.isActive ? 'Política desactivada.' : 'Política activada para footer y checkout.'
    );
  };

  const handleConfirmDelete = async (id: string) => {
    if (isSaving) {
      return;
    }
    const next = policies.filter((item) => item.id !== id);
    const ok = await persistPolicies(next, 'Política legal eliminada.');
    if (ok) {
      setConfirmDeleteId(null);
      if (editingId === id) {
        closeEditor();
      }
    }
  };

  return (
    <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-color)] pb-4">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
            <Scale className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-[var(--text-main)]">
                Gestor de Términos y Políticas (Legislación Chilena)
              </h2>
              <span className="inline-flex items-center rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-main)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-main)]">
                {policies.length} políticas ({activeCount} activas)
              </span>
            </div>
            <p className="mt-0.5 text-sm text-[var(--text-muted)]">
              Textos legales alineados a Ley N° 19.496 (Consumidor), Ley N° 19.628 y Ley N° 21.719 (Datos
              Personales).
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openNewEditor}
          disabled={isSaving}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-xs font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Nueva Política</span>
        </button>
      </div>

      {loadError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Inline Collapsible Editor */}
      {isEditorOpen && (
        <form
          onSubmit={handleSaveForm}
          className="mb-5 space-y-4 rounded-[var(--radius-md)] border border-[var(--color-primary)]/40 bg-[var(--bg-main)] p-4 sm:p-5"
          noValidate
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-color)] pb-3">
            <h3 className="text-sm font-bold text-[var(--text-main)]">
              {editingId ? `Editando: ${formTitle || 'Política Legal'}` : 'Nueva Política o Documento Legal'}
            </h3>
            <button
              type="button"
              onClick={closeEditor}
              aria-label="Cerrar editor de política"
              className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-3 py-2 text-xs text-[var(--color-danger)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label htmlFor={titleId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                Título del Documento *
              </label>
              <input
                id={titleId}
                type="text"
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                required
                placeholder="Ej. Política de Privacidad y Datos"
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
              />
            </div>

            <div>
              <label htmlFor={slugId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                Identificador (slug, opcional)
              </label>
              <input
                id={slugId}
                type="text"
                value={formSlug}
                onChange={(e) => setFormSlug(e.target.value)}
                placeholder="Se autogenera si se deja vacío"
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 font-mono text-sm text-[var(--text-main)]"
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor={summaryId}
                className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
              >
                Marco Legal / Referencia (opcional)
              </label>
              <input
                id={summaryId}
                type="text"
                value={formSummary}
                onChange={(e) => setFormSummary(e.target.value)}
                placeholder="Ej. Ley N° 19.628 y Ley N° 21.719"
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
              />
            </div>

            <div className="flex items-end pb-1">
              <label
                htmlFor={activeId}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 text-sm font-medium text-[var(--text-main)]"
              >
                <input
                  id={activeId}
                  type="checkbox"
                  checked={formActive}
                  onChange={(e) => setFormActive(e.target.checked)}
                  className="h-4 w-4 accent-[var(--color-primary)]"
                />
                <span>Política Activa (visible en footer y checkout)</span>
              </label>
            </div>
          </div>

          <div>
            <label htmlFor={contentId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
              Contenido del Documento Legal *
            </label>
            <textarea
              id={contentId}
              rows={8}
              value={formContent}
              onChange={(e) => setFormContent(e.target.value)}
              required
              placeholder="Redacta los términos y condiciones o política de privacidad..."
              className="w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 text-sm text-[var(--text-main)]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-color)] pt-3">
            <div>
              {editingId && confirmDeleteId === editingId ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-[var(--color-danger)]">
                    ¿Confirmar eliminación?
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleConfirmDelete(editingId)}
                    disabled={isSaving}
                    className="inline-flex min-h-[38px] items-center rounded-[var(--radius-sm)] bg-[var(--color-danger)] px-3 text-xs font-semibold text-white disabled:opacity-60"
                  >
                    Sí, eliminar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    disabled={isSaving}
                    className="inline-flex min-h-[38px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-main)]"
                  >
                    No
                  </button>
                </div>
              ) : editingId ? (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(editingId)}
                  disabled={isSaving}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-3.5 text-xs font-semibold text-[var(--color-danger)]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Eliminar</span>
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={closeEditor}
                disabled={isSaving}
                className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-xs font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
              >
                {isSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{editingId ? 'Actualizar Política' : 'Guardar Política'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Filter & Search Toolbar */}
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar políticas por estado">
          {(['Todas', 'Activas', 'Inactivas'] as const).map((status) => {
            const active = statusFilter === status;
            return (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`inline-flex min-h-[38px] items-center rounded-[var(--radius-full)] border px-3 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                    : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                {status}
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <label htmlFor={searchId} className="sr-only">
            Buscar política legal
          </label>
          <input
            id={searchId}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar política o ley..."
            className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] pl-9 pr-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
          />
        </div>
      </div>

      {isFiltered && policies.length > 1 && (
        <p className="mb-3 text-xs text-[var(--text-muted)]">
          Quita el filtro de estado o búsqueda para reordenar las políticas con las flechas.
        </p>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          <span>Cargando políticas legales...</span>
        </div>
      ) : filteredPolicies.length === 0 ? (
        <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-color)] bg-[var(--bg-main)] p-8 text-center">
          <p className="text-sm font-semibold text-[var(--text-main)]">
            {policies.length === 0
              ? 'Aún no hay documentos legales registrados.'
              : 'No se encontraron políticas con el filtro actual.'}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Agrega tus términos y condiciones o políticas de privacidad para mostrarlos en el storefront.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredPolicies.map((policy) => {
            const fullIndex = policies.findIndex((p) => p.id === policy.id);
            const isFirst = fullIndex <= 0;
            const isLast = fullIndex === -1 || fullIndex >= policies.length - 1;
            const confirmingRowDelete = confirmDeleteId === policy.id;

            return (
              <div
                key={policy.id}
                className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[var(--text-muted)]">
                      #{fullIndex >= 0 ? fullIndex + 1 : policy.sortOrder}
                    </span>
                    <span className="inline-flex rounded-[var(--radius-full)] bg-[var(--bg-elevated)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--text-main)]">
                      {policy.slug || 'sin-slug'}
                    </span>
                    {policy.updatedAt && (
                      <span className="text-xs text-[var(--text-muted)]">
                        Actualizada: {formatSantiagoDateTime(policy.updatedAt) || policy.updatedAt}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-bold text-[var(--text-main)]">{policy.title}</p>
                  <p className="line-clamp-2 text-xs text-[var(--text-muted)]">
                    {policy.summary || policy.content}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleMove(fullIndex, 'up')}
                    disabled={isFiltered || isFirst || isSaving}
                    aria-label={`Subir política ${policy.title}`}
                    title={isFiltered ? 'Disponible sin filtros' : 'Subir'}
                    className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleMove(fullIndex, 'down')}
                    disabled={isFiltered || isLast || isSaving}
                    aria-label={`Bajar política ${policy.title}`}
                    title={isFiltered ? 'Disponible sin filtros' : 'Bajar'}
                    className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleToggleActive(policy)}
                    disabled={isSaving}
                    className={`inline-flex min-h-[40px] items-center rounded-[var(--radius-sm)] border px-3 text-xs font-semibold transition-colors disabled:opacity-60 ${
                      policy.isActive
                        ? 'border-[var(--color-success)]/35 bg-[var(--color-success-bg)] text-[var(--color-success)]'
                        : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                    }`}
                  >
                    {policy.isActive ? 'Activa' : 'Inactiva'}
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditEditor(policy)}
                    disabled={isSaving}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-60"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Editar</span>
                  </button>

                  {confirmingRowDelete ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleConfirmDelete(policy.id)}
                        disabled={isSaving}
                        className="inline-flex min-h-[40px] items-center rounded-[var(--radius-sm)] bg-[var(--color-danger)] px-2.5 text-xs font-semibold text-white"
                      >
                        Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        disabled={isSaving}
                        className="inline-flex min-h-[40px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--text-main)]"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(policy.id)}
                      disabled={isSaving}
                      aria-label={`Eliminar política ${policy.title}`}
                      className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] text-[var(--color-danger)] hover:opacity-90 disabled:opacity-60"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
