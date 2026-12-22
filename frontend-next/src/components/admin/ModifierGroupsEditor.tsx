'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent
} from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X
} from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { catalogApi } from '@/lib/api/catalog';
import { ApiClientError } from '@/lib/api/client';
import type {
  ModifierGroupDto,
  ModifierOptionDto,
  ModifierSelectionType
} from '@/types/api';
import { formatCLP } from './admin-labels';

export interface ProductModifierAssignmentPickerProps {
  modifierGroups: ModifierGroupDto[];
  selectedGroupIds: string[];
  onChangeSelectedGroupIds: (nextIds: string[]) => void;
  productId?: string | null;
  onApplied?: () => Promise<void>;
  disabled?: boolean;
}

export function ProductModifierAssignmentPicker({
  modifierGroups,
  selectedGroupIds,
  onChangeSelectedGroupIds,
  productId,
  onApplied,
  disabled = false
}: ProductModifierAssignmentPickerProps) {
  const { showToast } = useToast();
  const { t } = useI18n();
  const [isApplying, setIsApplying] = useState(false);

  const groupById = useMemo(() => {
    const map = new Map<string, ModifierGroupDto>();
    for (const group of modifierGroups) {
      map.set(group.id, group);
    }
    return map;
  }, [modifierGroups]);

  const orderedSelectedGroups = useMemo(
    () =>
      selectedGroupIds
        .map((id) => groupById.get(id))
        .filter((item): item is ModifierGroupDto => Boolean(item)),
    [selectedGroupIds, groupById]
  );

  const unselectedGroups = useMemo(() => {
    const selectedSet = new Set(selectedGroupIds);
    return modifierGroups.filter((g) => !selectedSet.has(g.id));
  }, [modifierGroups, selectedGroupIds]);

  const toggleGroup = (groupId: string) => {
    if (disabled) {
      return;
    }
    if (selectedGroupIds.includes(groupId)) {
      onChangeSelectedGroupIds(selectedGroupIds.filter((id) => id !== groupId));
    } else {
      onChangeSelectedGroupIds([...selectedGroupIds, groupId]);
    }
  };

  const moveGroup = (index: number, delta: -1 | 1) => {
    if (disabled) {
      return;
    }
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= selectedGroupIds.length) {
      return;
    }
    const next = [...selectedGroupIds];
    const [item] = next.splice(index, 1);
    if (!item) {
      return;
    }
    next.splice(targetIndex, 0, item);
    onChangeSelectedGroupIds(next);
  };

  const handleApplyImmediately = async () => {
    if (!productId || disabled) {
      return;
    }
    setIsApplying(true);
    try {
      await catalogApi.replaceProductModifierGroups(productId, {
        groupIds: selectedGroupIds
      });
      showToast('Grupos de modificadores asignados al producto.', 'success');
      if (onApplied) {
        await onApplied();
      }
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-[var(--text-main)]">
            Grupos de Modificadores N:M ({orderedSelectedGroups.length} asignados)
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Marca los grupos aplicables y ajusta el orden en que aparecerán en la tienda.
          </p>
        </div>
        {productId && (
          <button
            type="button"
            onClick={() => void handleApplyImmediately()}
            disabled={disabled || isApplying}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-primary)]/40 bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--color-primary-text)] transition-colors hover:bg-[var(--color-primary)]/10 disabled:opacity-50"
          >
            {isApplying ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Aplicar grupos ahora</span>
          </button>
        )}
      </div>

      {modifierGroups.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">
          No hay grupos de modificadores creados. Créalos en la pestaña &ldquo;Grupos de
          Modificadores&rdquo;.
        </p>
      ) : (
        <div className="space-y-2">
          {orderedSelectedGroups.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-primary-text)]">
                Asignados (orden activo)
              </p>
              {orderedSelectedGroups.map((group, idx) => (
                <div
                  key={group.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--color-primary)]/40 bg-[var(--bg-surface)] px-3 py-1.5"
                >
                  <label className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center gap-2.5 text-sm font-medium text-[var(--text-main)]">
                    <input
                      type="checkbox"
                      checked
                      onChange={() => toggleGroup(group.id)}
                      disabled={disabled || isApplying}
                      className="h-4 w-4 rounded accent-[var(--color-primary)]"
                    />
                    <span className="font-semibold">{group.name}</span>
                    <span className="rounded-[var(--radius-full)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-muted)]">
                      {group.selectionType === 'SINGLE' ? 'Único' : 'Múltiple'} ({group.minSelect}-
                      {group.maxSelect}) · {group.options.length} opc.
                    </span>
                  </label>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => moveGroup(idx, -1)}
                      disabled={disabled || isApplying || idx === 0}
                      aria-label={`Subir grupo ${group.name}`}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-40"
                    >
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveGroup(idx, 1)}
                      disabled={
                        disabled || isApplying || idx === orderedSelectedGroups.length - 1
                      }
                      aria-label={`Bajar grupo ${group.name}`}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-40"
                    >
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {unselectedGroups.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Disponibles para asignar
              </p>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {unselectedGroups.map((group) => (
                  <label
                    key={group.id}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                  >
                    <input
                      type="checkbox"
                      checked={false}
                      onChange={() => toggleGroup(group.id)}
                      disabled={disabled || isApplying}
                      className="h-4 w-4 rounded accent-[var(--color-primary)]"
                    />
                    <span className="truncate font-medium">{group.name}</span>
                    <span className="ml-auto shrink-0 text-[11px] text-[var(--text-muted)]">
                      {group.selectionType === 'SINGLE' ? 'Único' : 'Múlt.'} ({group.minSelect}-
                      {group.maxSelect})
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

type ConfirmDeleteItem =
  | { kind: 'group'; group: ModifierGroupDto }
  | { kind: 'option'; option: ModifierOptionDto };

interface ConfirmModifierDeleteModalProps {
  target: ConfirmDeleteItem | null;
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

function ConfirmModifierDeleteModal({
  target,
  isDeleting,
  onCancel,
  onConfirm
}: ConfirmModifierDeleteModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!target) {
      return;
    }
    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      cancelBtnRef.current?.focus();
    }, 20);
    return () => {
      window.clearTimeout(timer);
      lastFocusedRef.current?.focus?.();
    };
  }, [target]);

  useEffect(() => {
    if (!target) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isDeleting) {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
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
  }, [target, isDeleting, onCancel]);

  if (!target) {
    return null;
  }

  const label = target.kind === 'group' ? target.group.name : target.option.name;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isDeleting) {
          onCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-md overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-danger-bg)] text-[var(--color-danger)]">
              <Trash2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 id={titleId} className="text-base font-bold text-[var(--text-main)]">
              {target.kind === 'group' ? 'Eliminar grupo de modificadores' : 'Eliminar opción'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            aria-label="Cerrar diálogo"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)] disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2.5 p-5 text-sm text-[var(--text-main)]">
          <p>
            ¿Seguro que deseas eliminar{' '}
            <span className="font-bold text-[var(--color-primary-text)]">{label}</span>?
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {target.kind === 'group'
              ? 'Se eliminarán también sus opciones y se desvinculará de todos los productos.'
              : 'Esta opción dejará de estar disponible para los productos que usen este grupo.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-color)] px-5 py-4">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void onConfirm()}
            disabled={isDeleting}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-danger)] px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isDeleting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>Eliminar</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export interface ModifierGroupsManagerProps {
  onChanged: () => Promise<void>;
}

export function ModifierGroupsManager({ onChanged }: ModifierGroupsManagerProps) {
  const { showToast } = useToast();
  const { t } = useI18n();

  const [groups, setGroups] = useState<ModifierGroupDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(null);

  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupName, setGroupName] = useState('');
  const [selectionType, setSelectionType] = useState<ModifierSelectionType>('SINGLE');
  const [minSelectStr, setMinSelectStr] = useState('0');
  const [maxSelectStr, setMaxSelectStr] = useState('1');
  const [groupSortOrderStr, setGroupSortOrderStr] = useState('0');
  const [groupFormError, setGroupFormError] = useState<string | null>(null);
  const [isSavingGroup, setIsSavingGroup] = useState(false);

  const [newOptionName, setNewOptionName] = useState('');
  const [newOptionPriceStr, setNewOptionPriceStr] = useState('0');
  const [newOptionAvailable, setNewOptionAvailable] = useState(true);
  const [isCreatingOption, setIsCreatingOption] = useState(false);

  const [editingOptionId, setEditingOptionId] = useState<string | null>(null);
  const [editOptionName, setEditOptionName] = useState('');
  const [editOptionPriceStr, setEditOptionPriceStr] = useState('0');
  const [editOptionSortStr, setEditOptionSortStr] = useState('0');
  const [busyOptionId, setBusyOptionId] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ConfirmDeleteItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const requestIdRef = useRef(0);

  const groupNameId = useId();
  const selectionTypeId = useId();
  const minSelectId = useId();
  const maxSelectId = useId();
  const sortOrderId = useId();

  const fetchGroups = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await catalogApi.listModifierGroups(true);
      if (reqId !== requestIdRef.current) {
        return;
      }
      setGroups(Array.isArray(res.modifierGroups) ? res.modifierGroups : []);
    } catch (err) {
      if (reqId !== requestIdRef.current) {
        return;
      }
      setLoadError(err instanceof ApiClientError ? err.message : t('common.errorGeneric'));
    } finally {
      if (reqId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [t]);

  useEffect(() => {
    void fetchGroups();
  }, [fetchGroups]);

  const resetGroupForm = useCallback(() => {
    setEditingGroupId(null);
    setGroupName('');
    setSelectionType('SINGLE');
    setMinSelectStr('0');
    setMaxSelectStr('1');
    setGroupSortOrderStr('0');
    setGroupFormError(null);
  }, []);

  const handleSelectionTypeChange = (nextType: ModifierSelectionType) => {
    setSelectionType(nextType);
    if (nextType === 'SINGLE') {
      setMaxSelectStr('1');
      setMinSelectStr((prev) => (Number(prev) >= 1 ? '1' : '0'));
    } else {
      setMaxSelectStr((prev) => (Number(prev) < 1 ? '1' : prev));
    }
  };

  const startEditGroup = (group: ModifierGroupDto) => {
    setEditingGroupId(group.id);
    setGroupName(group.name);
    setSelectionType(group.selectionType);
    setMinSelectStr(
      group.selectionType === 'SINGLE'
        ? String(Math.min(1, Math.max(0, group.minSelect)))
        : String(group.minSelect)
    );
    setMaxSelectStr(
      group.selectionType === 'SINGLE' ? '1' : String(Math.max(1, group.maxSelect))
    );
    setGroupSortOrderStr(String(group.sortOrder ?? 0));
    setGroupFormError(null);
  };

  const handleGroupSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setGroupFormError(null);

    const trimmedName = groupName.trim();
    if (!trimmedName || trimmedName.length > 120) {
      setGroupFormError('El nombre del grupo es obligatorio (1 a 120 caracteres).');
      return;
    }

    const parsedMin = Number(minSelectStr);
    const parsedMax = selectionType === 'SINGLE' ? 1 : Number(maxSelectStr);
    const parsedSort = Number(groupSortOrderStr || '0');

    if (!Number.isInteger(parsedMin) || parsedMin < 0 || parsedMin > 50) {
      setGroupFormError('El mínimo de selección debe ser un entero entre 0 y 50.');
      return;
    }
    if (selectionType === 'SINGLE' && parsedMin > 1) {
      setGroupFormError('En selección única, el mínimo permitido es 0 (Opcional) o 1 (Obligatorio).');
      return;
    }
    if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 50) {
      setGroupFormError('El máximo de selección debe ser un entero entre 1 y 50.');
      return;
    }
    if (parsedMax < parsedMin) {
      setGroupFormError('El máximo de selección debe ser mayor o igual al mínimo.');
      return;
    }
    if (!Number.isInteger(parsedSort) || parsedSort < 0) {
      setGroupFormError('El orden debe ser un entero mayor o igual a 0.');
      return;
    }

    setIsSavingGroup(true);
    try {
      if (editingGroupId) {
        await catalogApi.updateModifierGroup(editingGroupId, {
          name: trimmedName,
          selectionType,
          minSelect: parsedMin,
          maxSelect: parsedMax,
          sortOrder: parsedSort
        });
        showToast('Grupo de modificadores actualizado.', 'success');
      } else {
        const res = await catalogApi.createModifierGroup({
          name: trimmedName,
          selectionType,
          minSelect: parsedMin,
          maxSelect: parsedMax,
          sortOrder: parsedSort
        });
        if (res.modifierGroup?.id) {
          setExpandedGroupId(res.modifierGroup.id);
        }
        showToast('Grupo de modificadores creado.', 'success');
      }
      resetGroupForm();
      await Promise.all([fetchGroups(), onChanged()]);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      setGroupFormError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSavingGroup(false);
    }
  };

  const handleToggleExpand = (groupId: string) => {
    setEditingOptionId(null);
    setNewOptionName('');
    setNewOptionPriceStr('0');
    setNewOptionAvailable(true);
    setExpandedGroupId((prev) => (prev === groupId ? null : groupId));
  };

  const handleCreateOption = async (event: FormEvent<HTMLFormElement>, groupId: string) => {
    event.preventDefault();
    const trimmedName = newOptionName.trim();
    if (!trimmedName || trimmedName.length > 120) {
      showToast('El nombre de la opción es obligatorio (máx. 120 caracteres).', 'error');
      return;
    }
    const priceDelta = Number(newOptionPriceStr || '0');
    if (!Number.isInteger(priceDelta) || priceDelta < 0 || priceDelta > 500000) {
      showToast('El precio adicional debe ser un entero CLP entre $0 y $500.000.', 'error');
      return;
    }

    setIsCreatingOption(true);
    try {
      await catalogApi.createModifierOption(groupId, {
        name: trimmedName,
        priceDelta,
        isAvailable: newOptionAvailable
      });
      setNewOptionName('');
      setNewOptionPriceStr('0');
      setNewOptionAvailable(true);
      showToast('Opción agregada al grupo.', 'success');
      await Promise.all([fetchGroups(), onChanged()]);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setIsCreatingOption(false);
    }
  };

  const startEditOption = (option: ModifierOptionDto) => {
    setEditingOptionId(option.id);
    setEditOptionName(option.name);
    setEditOptionPriceStr(String(option.priceDelta ?? 0));
    setEditOptionSortStr(String(option.sortOrder ?? 0));
  };

  const handleSaveOption = async (optionId: string) => {
    const trimmedName = editOptionName.trim();
    if (!trimmedName || trimmedName.length > 120) {
      showToast('El nombre de la opción debe tener entre 1 y 120 caracteres.', 'error');
      return;
    }
    const priceDelta = Number(editOptionPriceStr || '0');
    if (!Number.isInteger(priceDelta) || priceDelta < 0 || priceDelta > 500000) {
      showToast('El precio adicional debe ser un entero CLP entre $0 y $500.000.', 'error');
      return;
    }
    const sortOrder = Number(editOptionSortStr || '0');
    if (!Number.isInteger(sortOrder) || sortOrder < 0) {
      showToast('El orden debe ser un entero mayor o igual a 0.', 'error');
      return;
    }

    setBusyOptionId(optionId);
    try {
      await catalogApi.updateModifierOption(optionId, {
        name: trimmedName,
        priceDelta,
        sortOrder
      });
      setEditingOptionId(null);
      showToast('Opción actualizada.', 'success');
      await Promise.all([fetchGroups(), onChanged()]);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setBusyOptionId(null);
    }
  };

  const handleToggleOptionAvailability = async (option: ModifierOptionDto) => {
    setBusyOptionId(option.id);
    try {
      await catalogApi.updateModifierOption(option.id, {
        isAvailable: !option.isAvailable
      });
      showToast(
        option.isAvailable ? 'Opción marcada como agotada.' : 'Opción activada.',
        'info'
      );
      await Promise.all([fetchGroups(), onChanged()]);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setBusyOptionId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) {
      return;
    }
    setIsDeleting(true);
    try {
      if (deleteTarget.kind === 'group') {
        await catalogApi.deleteModifierGroup(deleteTarget.group.id);
        if (editingGroupId === deleteTarget.group.id) {
          resetGroupForm();
        }
        if (expandedGroupId === deleteTarget.group.id) {
          setExpandedGroupId(null);
        }
        showToast(`Grupo "${deleteTarget.group.name}" eliminado.`, 'info');
      } else {
        await catalogApi.deleteModifierOption(deleteTarget.option.id);
        if (editingOptionId === deleteTarget.option.id) {
          setEditingOptionId(null);
        }
        showToast(`Opción "${deleteTarget.option.name}" eliminada.`, 'info');
      }
      setDeleteTarget(null);
      await Promise.all([fetchGroups(), onChanged()]);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden="true" />
              <h2 className="text-lg font-bold text-[var(--text-main)]">
                Grupos de Modificadores N:M
              </h2>
            </div>
            <p className="text-sm text-[var(--text-muted)]">
              Crea grupos reutilizables (proteínas, salsas, bebidas, acompañamientos) y asigna sus
              reglas de selección única o múltiple.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void fetchGroups()}
            disabled={isLoading}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 text-sm font-semibold text-[var(--text-main)] hover:bg-[var(--bg-main)] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Actualizar</span>
          </button>
        </div>

        <form
          onSubmit={handleGroupSubmit}
          className="mb-6 space-y-4 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4"
          noValidate
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--text-main)]">
              {editingGroupId ? `Editando Grupo: ${groupName}` : 'Nuevo Grupo de Modificadores'}
            </h3>
            {editingGroupId && (
              <button
                type="button"
                onClick={resetGroupForm}
                className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
              >
                Cancelar edición
              </button>
            )}
          </div>

          {groupFormError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-3.5 py-2.5 text-sm text-[var(--color-danger)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{groupFormError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <label
                htmlFor={groupNameId}
                className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
              >
                Nombre del Grupo *
              </label>
              <input
                id={groupNameId}
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                maxLength={120}
                required
                disabled={isSavingGroup}
                placeholder="Ej: Elige tu salsa o proteína"
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
              />
            </div>

            <div>
              <label
                htmlFor={selectionTypeId}
                className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
              >
                Tipo de Selección
              </label>
              <select
                id={selectionTypeId}
                value={selectionType}
                onChange={(e) =>
                  handleSelectionTypeChange(e.target.value as ModifierSelectionType)
                }
                disabled={isSavingGroup}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
              >
                <option value="SINGLE">Única (máx 1)</option>
                <option value="MULTIPLE">Múltiple</option>
              </select>
            </div>

            <div>
              <label
                htmlFor={minSelectId}
                className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
              >
                Mínimo
              </label>
              {selectionType === 'SINGLE' ? (
                <select
                  id={minSelectId}
                  value={Number(minSelectStr) >= 1 ? '1' : '0'}
                  onChange={(e) => setMinSelectStr(e.target.value)}
                  disabled={isSavingGroup}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                >
                  <option value="0">0 (Opcional)</option>
                  <option value="1">1 (Obligatorio)</option>
                </select>
              ) : (
                <input
                  id={minSelectId}
                  type="number"
                  min={0}
                  max={50}
                  step={1}
                  value={minSelectStr}
                  onChange={(e) => setMinSelectStr(e.target.value)}
                  disabled={isSavingGroup}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              )}
            </div>

            <div>
              <label
                htmlFor={maxSelectId}
                className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
              >
                Máximo
              </label>
              <input
                id={maxSelectId}
                type="number"
                min={1}
                max={50}
                step={1}
                value={selectionType === 'SINGLE' ? '1' : maxSelectStr}
                onChange={(e) => setMaxSelectStr(e.target.value)}
                disabled={isSavingGroup || selectionType === 'SINGLE'}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] disabled:opacity-65"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="w-36">
              <label
                htmlFor={sortOrderId}
                className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
              >
                Orden visual
              </label>
              <input
                id={sortOrderId}
                type="number"
                min={0}
                step={1}
                value={groupSortOrderStr}
                onChange={(e) => setGroupSortOrderStr(e.target.value)}
                disabled={isSavingGroup}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
              />
            </div>

            <button
              type="submit"
              disabled={isSavingGroup}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {isSavingGroup ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : editingGroupId ? (
                <Save className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Plus className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{editingGroupId ? 'Guardar Cambios' : 'Crear Grupo'}</span>
            </button>
          </div>
        </form>

        {loadError && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void fetchGroups()}
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--color-danger)]/40 bg-[var(--bg-surface)] px-3 text-xs font-semibold"
            >
              Reintentar
            </button>
          </div>
        )}

        {isLoading ? (
          <div className="space-y-3" role="status">
            <div className="h-20 animate-pulse rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
            <div className="h-20 animate-pulse rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
          </div>
        ) : groups.length === 0 ? (
          <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-color)] bg-[var(--bg-main)] p-8 text-center">
            <p className="text-sm font-semibold text-[var(--text-main)]">
              No hay grupos de modificadores creados aún.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {groups.map((group) => {
              const isExpanded = expandedGroupId === group.id;
              return (
                <article
                  key={group.id}
                  className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-[var(--text-main)]">
                          {group.name}
                        </h3>
                        <span className="rounded-[var(--radius-full)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-main)]">
                          {group.selectionType === 'SINGLE' ? 'Único' : 'Múltiple'}
                        </span>
                        <span className="rounded-[var(--radius-full)] bg-[var(--color-primary)]/12 px-2.5 py-0.5 text-xs font-semibold text-[var(--color-primary-text)]">
                          Min {group.minSelect} / Max {group.maxSelect}
                        </span>
                        <span className="text-xs text-[var(--text-muted)]">
                          {group.assignedProductsCount ?? 0} producto(s) · {group.options.length}{' '}
                          opción(es)
                        </span>
                      </div>

                      {group.options.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {group.options.map((opt) => (
                            <span
                              key={opt.id}
                              className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] border px-2 py-0.5 text-xs ${
                                opt.isAvailable
                                  ? 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)]'
                                  : 'border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] text-[var(--color-danger)] line-through'
                              }`}
                            >
                              <span>{opt.name}</span>
                              {opt.priceDelta > 0 && (
                                <span className="font-semibold text-[var(--color-primary-text)]">
                                  +{formatCLP(opt.priceDelta)}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleExpand(group.id)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                      >
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>Opciones ({group.options.length})</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => startEditGroup(group)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Editar</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ kind: 'group', group })}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/35 bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--color-danger)] hover:bg-[var(--color-danger-bg)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Eliminar</span>
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-4 space-y-4 border-t border-[var(--border-color)] pt-4">
                      <form
                        onSubmit={(e) => void handleCreateOption(e, group.id)}
                        className="grid grid-cols-1 items-end gap-3 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 sm:grid-cols-12"
                        noValidate
                      >
                        <div className="sm:col-span-5">
                          <label
                            htmlFor={`${group.id}-new-option-name`}
                            className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                          >
                            Nueva Opción *
                          </label>
                          <input
                            id={`${group.id}-new-option-name`}
                            type="text"
                            value={newOptionName}
                            onChange={(e) => setNewOptionName(e.target.value)}
                            maxLength={120}
                            disabled={isCreatingOption}
                            placeholder="Ej: Salmón extra"
                            className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label
                            htmlFor={`${group.id}-new-option-price`}
                            className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                          >
                            Recargo ($ CLP)
                          </label>
                          <input
                            id={`${group.id}-new-option-price`}
                            type="number"
                            min={0}
                            max={500000}
                            step={50}
                            value={newOptionPriceStr}
                            onChange={(e) => setNewOptionPriceStr(e.target.value)}
                            disabled={isCreatingOption}
                            className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label
                            htmlFor={`${group.id}-new-option-available`}
                            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--text-main)]"
                          >
                            <input
                              id={`${group.id}-new-option-available`}
                              type="checkbox"
                              checked={newOptionAvailable}
                              onChange={(e) => setNewOptionAvailable(e.target.checked)}
                              disabled={isCreatingOption}
                              className="h-4 w-4 rounded accent-[var(--color-primary)]"
                            />
                            <span>Disponible</span>
                          </label>
                        </div>

                        <div className="sm:col-span-2">
                          <button
                            type="submit"
                            disabled={isCreatingOption}
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-xs font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
                          >
                            {isCreatingOption ? (
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ) : (
                              <Plus className="h-4 w-4" aria-hidden="true" />
                            )}
                            <span>Agregar</span>
                          </button>
                        </div>
                      </form>

                      {group.options.length === 0 ? (
                        <p className="text-xs text-[var(--text-muted)]">
                          Este grupo todavía no tiene opciones registradas.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {group.options.map((opt) => {
                            const isEditingOpt = editingOptionId === opt.id;
                            const isBusyOpt = busyOptionId === opt.id;
                            return (
                              <div
                                key={opt.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2"
                              >
                                {isEditingOpt ? (
                                  <div className="flex flex-1 flex-wrap items-center gap-2">
                                    <input
                                      type="text"
                                      value={editOptionName}
                                      onChange={(e) => setEditOptionName(e.target.value)}
                                      maxLength={120}
                                      aria-label="Nombre de opción"
                                      className="min-h-[44px] min-w-[160px] flex-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-2.5 text-sm text-[var(--text-main)]"
                                    />
                                    <input
                                      type="number"
                                      min={0}
                                      max={500000}
                                      step={50}
                                      value={editOptionPriceStr}
                                      onChange={(e) => setEditOptionPriceStr(e.target.value)}
                                      aria-label="Recargo en CLP"
                                      className="min-h-[44px] w-28 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-2.5 text-sm text-[var(--text-main)]"
                                    />
                                    <input
                                      type="number"
                                      min={0}
                                      step={1}
                                      value={editOptionSortStr}
                                      onChange={(e) => setEditOptionSortStr(e.target.value)}
                                      aria-label="Orden"
                                      className="min-h-[44px] w-20 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-2.5 text-sm text-[var(--text-main)]"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => void handleSaveOption(opt.id)}
                                      disabled={isBusyOpt}
                                      className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-xs font-semibold text-[var(--color-primary-foreground)]"
                                    >
                                      {isBusyOpt ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                      ) : (
                                        <Save className="h-3.5 w-3.5" aria-hidden="true" />
                                      )}
                                      <span>Guardar</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingOptionId(null)}
                                      disabled={isBusyOpt}
                                      className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] px-3 text-xs font-semibold text-[var(--text-main)]"
                                    >
                                      Cancelar
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    <div className="flex flex-wrap items-center gap-2 text-sm">
                                      <span className="font-semibold text-[var(--text-main)]">
                                        {opt.name}
                                      </span>
                                      <span className="text-xs font-semibold text-[var(--color-primary-text)]">
                                        {opt.priceDelta > 0
                                          ? `+${formatCLP(opt.priceDelta)}`
                                          : 'Sin recargo ($0)'}
                                      </span>
                                      <span className="text-xs text-[var(--text-muted)]">
                                        Orden: {opt.sortOrder}
                                      </span>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => void handleToggleOptionAvailability(opt)}
                                        disabled={isBusyOpt}
                                        className={`inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] px-3 text-xs font-bold transition-colors ${
                                          opt.isAvailable
                                            ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                                            : 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
                                        }`}
                                      >
                                        {opt.isAvailable ? 'Disponible' : 'Agotado'}
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => startEditOption(opt)}
                                        disabled={isBusyOpt}
                                        aria-label={`Editar opción ${opt.name}`}
                                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                                      >
                                        <Edit3 className="h-4 w-4" aria-hidden="true" />
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => setDeleteTarget({ kind: 'option', option: opt })}
                                        disabled={isBusyOpt}
                                        aria-label={`Eliminar opción ${opt.name}`}
                                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-danger)]/35 text-[var(--color-danger)] hover:bg-[var(--color-danger-bg)]"
                                      >
                                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                                      </button>
                                    </div>
                                  </>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmModifierDeleteModal
        target={deleteTarget}
        isDeleting={isDeleting}
        onCancel={() => {
          if (!isDeleting) {
            setDeleteTarget(null);
          }
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
