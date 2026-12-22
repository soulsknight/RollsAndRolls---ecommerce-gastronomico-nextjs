'use client';

import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Edit3,
  HelpCircle,
  Loader2,
  Plus,
  Save,
  Search,
  Trash2,
  X
} from 'lucide-react';
import { useToast } from '@/components/providers/ToastProvider';
import { ApiClientError } from '@/lib/api/client';
import { storeApi } from '@/lib/api/store';
import type { FaqDto } from '@/types/api';

const SUGGESTED_CATEGORIES = ['Servicio delivery', 'Servicio en Local', 'Productos', 'Pagos y Cupones'];

export function FaqCmsPanel() {
  const { showToast } = useToast();

  const categoryId = useId();
  const questionId = useId();
  const answerId = useId();
  const activeId = useId();
  const datalistId = useId();
  const searchId = useId();

  const [faqs, setFaqs] = useState<FaqDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState('Todas');
  const [searchQuery, setSearchQuery] = useState('');

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formCategory, setFormCategory] = useState('General');
  const [formQuestion, setFormQuestion] = useState('');
  const [formAnswer, setFormAnswer] = useState('');
  const [formActive, setFormActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadFaqs = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await storeApi.getFaqs(true);
      const sorted = [...(res.faqs ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
      setFaqs(sorted);
    } catch (err) {
      setLoadError(err instanceof ApiClientError ? err.message : 'No se pudieron cargar las FAQs.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFaqs();
  }, [loadFaqs]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const faq of faqs) {
      set.add(faq.category.trim() || 'General');
    }
    return ['Todas', ...Array.from(set)];
  }, [faqs]);

  const activeCount = useMemo(() => faqs.filter((f) => f.isActive).length, [faqs]);

  const isFiltered = selectedCategory !== 'Todas' || searchQuery.trim().length > 0;

  const filteredFaqs = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return faqs.filter((faq) => {
      const cat = faq.category.trim() || 'General';
      if (selectedCategory !== 'Todas' && cat !== selectedCategory) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        faq.question.toLowerCase().includes(query) ||
        faq.answer.toLowerCase().includes(query) ||
        cat.toLowerCase().includes(query)
      );
    });
  }, [faqs, selectedCategory, searchQuery]);

  const persistFaqs = async (nextList: FaqDto[], successMessage: string) => {
    const reindexed = nextList.map((item, idx) => ({
      ...item,
      sortOrder: idx + 1
    }));
    setIsSaving(true);
    try {
      const res = await storeApi.saveFaqs(reindexed);
      const saved = [...(res.faqs ?? reindexed)].sort((a, b) => a.sortOrder - b.sortOrder);
      setFaqs(saved);
      showToast(successMessage, 'success');
      return true;
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'No se pudieron guardar las FAQs.', 'error');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const openNewEditor = () => {
    setEditingId(null);
    setFormCategory(selectedCategory !== 'Todas' ? selectedCategory : 'Servicio delivery');
    setFormQuestion('');
    setFormAnswer('');
    setFormActive(true);
    setFormError(null);
    setConfirmDeleteId(null);
    setIsEditorOpen(true);
  };

  const openEditEditor = (faq: FaqDto) => {
    setEditingId(faq.id);
    setFormCategory(faq.category || 'General');
    setFormQuestion(faq.question);
    setFormAnswer(faq.answer);
    setFormActive(faq.isActive);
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

    const trimmedCategory = formCategory.trim() || 'General';
    const trimmedQuestion = formQuestion.trim();
    const trimmedAnswer = formAnswer.trim();

    if (!trimmedQuestion) {
      setFormError('La pregunta es obligatoria.');
      return;
    }
    if (!trimmedAnswer) {
      setFormError('La respuesta es obligatoria.');
      return;
    }

    let nextList: FaqDto[];
    if (editingId) {
      nextList = faqs.map((item) =>
        item.id === editingId
          ? {
              ...item,
              category: trimmedCategory,
              question: trimmedQuestion,
              answer: trimmedAnswer,
              isActive: formActive
            }
          : item
      );
    } else {
      const newFaq: FaqDto = {
        id: `faq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        category: trimmedCategory,
        question: trimmedQuestion,
        answer: trimmedAnswer,
        isActive: formActive,
        sortOrder: faqs.length + 1
      };
      nextList = [...faqs, newFaq];
    }

    const ok = await persistFaqs(
      nextList,
      editingId ? 'Pregunta frecuente actualizada.' : 'Pregunta frecuente creada.'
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
    if (targetIndex < 0 || targetIndex >= faqs.length) {
      return;
    }
    const currentItem = faqs[index];
    const targetItem = faqs[targetIndex];
    if (!currentItem || !targetItem) {
      return;
    }
    const next = [...faqs];
    next[index] = targetItem;
    next[targetIndex] = currentItem;
    await persistFaqs(next, 'Orden de preguntas frecuentes actualizado.');
  };

  const handleToggleActive = async (faq: FaqDto) => {
    if (isSaving) {
      return;
    }
    const next = faqs.map((item) => (item.id === faq.id ? { ...item, isActive: !item.isActive } : item));
    await persistFaqs(
      next,
      faq.isActive ? 'Pregunta ocultada de la tienda.' : 'Pregunta activada en la tienda.'
    );
  };

  const handleConfirmDelete = async (id: string) => {
    if (isSaving) {
      return;
    }
    const next = faqs.filter((item) => item.id !== id);
    const ok = await persistFaqs(next, 'Pregunta frecuente eliminada.');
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
            <HelpCircle className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-[var(--text-main)]">
                Gestor de Preguntas Frecuentes (FAQ)
              </h2>
              <span className="inline-flex items-center rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-main)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-main)]">
                {faqs.length} preguntas ({activeCount} activas)
              </span>
            </div>
            <p className="mt-0.5 text-sm text-[var(--text-muted)]">
              Administra las preguntas visibles en la página pública de ayuda y su orden de aparición.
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
          <span>Nueva Pregunta</span>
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
              {editingId ? 'Editando Pregunta Frecuente' : 'Nueva Pregunta Frecuente'}
            </h3>
            <button
              type="button"
              onClick={closeEditor}
              aria-label="Cerrar editor"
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
              <label
                htmlFor={categoryId}
                className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
              >
                Categoría *
              </label>
              <input
                id={categoryId}
                type="text"
                list={datalistId}
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                required
                placeholder="Ej. Servicio delivery"
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
              />
              <datalist id={datalistId}>
                {SUGGESTED_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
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
                <span>Pregunta Activa (visible en tienda)</span>
              </label>
            </div>
          </div>

          <div>
            <label
              htmlFor={questionId}
              className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
            >
              Pregunta *
            </label>
            <input
              id={questionId}
              type="text"
              value={formQuestion}
              onChange={(e) => setFormQuestion(e.target.value)}
              required
              placeholder="Ej. ¿Cuál es el tiempo estimado de entrega?"
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
            />
          </div>

          <div>
            <label htmlFor={answerId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
              Respuesta *
            </label>
            <textarea
              id={answerId}
              rows={3}
              value={formAnswer}
              onChange={(e) => setFormAnswer(e.target.value)}
              required
              placeholder="Redacta una respuesta clara para tus clientes..."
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
                <span>{editingId ? 'Actualizar Pregunta' : 'Guardar Pregunta'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Filter & Search Toolbar */}
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar FAQs por categoría">
          {categories.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`inline-flex min-h-[38px] items-center rounded-[var(--radius-full)] border px-3 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                    : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                {cat}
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
            Buscar pregunta frecuente
          </label>
          <input
            id={searchId}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar pregunta..."
            className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] pl-9 pr-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
          />
        </div>
      </div>

      {isFiltered && faqs.length > 1 && (
        <p className="mb-3 text-xs text-[var(--text-muted)]">
          Quita el filtro de categoría o búsqueda para reordenar las preguntas con las flechas.
        </p>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          <span>Cargando preguntas frecuentes...</span>
        </div>
      ) : filteredFaqs.length === 0 ? (
        <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-color)] bg-[var(--bg-main)] p-8 text-center">
          <p className="text-sm font-semibold text-[var(--text-main)]">
            {faqs.length === 0
              ? 'Aún no hay preguntas frecuentes registradas.'
              : 'No se encontraron preguntas con el filtro actual.'}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Crea una nueva pregunta frecuente o limpia los filtros para ver todo el listado.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredFaqs.map((faq) => {
            const fullIndex = faqs.findIndex((f) => f.id === faq.id);
            const isFirst = fullIndex <= 0;
            const isLast = fullIndex === -1 || fullIndex >= faqs.length - 1;
            const confirmingRowDelete = confirmDeleteId === faq.id;

            return (
              <div
                key={faq.id}
                className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[var(--text-muted)]">
                      #{fullIndex >= 0 ? fullIndex + 1 : faq.sortOrder}
                    </span>
                    <span className="inline-flex rounded-[var(--radius-full)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-main)]">
                      {faq.category || 'General'}
                    </span>
                    {!faq.isActive && (
                      <span className="inline-flex rounded-[var(--radius-full)] bg-[var(--color-warning-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--color-warning)]">
                        Oculta
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-bold text-[var(--text-main)]">{faq.question}</p>
                  <p className="line-clamp-2 text-xs text-[var(--text-muted)]">{faq.answer}</p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleMove(fullIndex, 'up')}
                    disabled={isFiltered || isFirst || isSaving}
                    aria-label={`Subir pregunta ${faq.question}`}
                    title={isFiltered ? 'Disponible sin filtros' : 'Subir'}
                    className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleMove(fullIndex, 'down')}
                    disabled={isFiltered || isLast || isSaving}
                    aria-label={`Bajar pregunta ${faq.question}`}
                    title={isFiltered ? 'Disponible sin filtros' : 'Bajar'}
                    className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleToggleActive(faq)}
                    disabled={isSaving}
                    className={`inline-flex min-h-[40px] items-center rounded-[var(--radius-sm)] border px-3 text-xs font-semibold transition-colors disabled:opacity-60 ${
                      faq.isActive
                        ? 'border-[var(--color-success)]/35 bg-[var(--color-success-bg)] text-[var(--color-success)]'
                        : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                    }`}
                  >
                    {faq.isActive ? 'Activa' : 'Oculta'}
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditEditor(faq)}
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
                        onClick={() => void handleConfirmDelete(faq.id)}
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
                      onClick={() => setConfirmDeleteId(faq.id)}
                      disabled={isSaving}
                      aria-label={`Eliminar pregunta ${faq.question}`}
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
