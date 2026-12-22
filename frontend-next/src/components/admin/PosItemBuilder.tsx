'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Coffee,
  Droplet,
  Minus,
  Plus,
  Sparkles,
  Utensils,
  X
} from 'lucide-react';
import type {
  CatalogOptionItemDto,
  CatalogOptionsDto,
  IncludedExtraEntry,
  ProductDto,
  RollBreakdownEntry,
  SelectedModifierSelection,
  SelectedOptionRef
} from '@/types/api';
import { formatCLP } from './admin-labels';
import {
  categorizeSuggestedAddons,
  cleanRollChoiceName,
  resolveProductRecipeConfig,
  type AddonBucket,
  type ExtendedRecipeRollGroupDto
} from './ops-helpers';

export interface PosBuilderCommitPayload {
  productId: string;
  productName: string;
  basePrice: number;
  unitExtraPrice: number;
  unitPrice: number;
  selectedModifiers: SelectedModifierSelection[];
  rollBreakdown: RollBreakdownEntry[];
  includedExtras: IncludedExtraEntry[];
  selectedFillings: SelectedOptionRef[];
  selectedAddons: SelectedOptionRef[];
  notes: string;
}

export interface PosItemBuilderProps {
  product: ProductDto;
  customBuilderEnabled: boolean;
  catalogOptions: CatalogOptionsDto | null;
  quantity: number;
  editingLineId: string | null;
  initialValue?: Partial<PosBuilderCommitPayload> | null;
  onConfirm: (payload: PosBuilderCommitPayload, options: { addAnother: boolean }) => void;
  onCancel: () => void;
}

interface RollSelection {
  wrapping: string;
  protein: string;
}

function AddonTabIcon({ bucketKey }: { bucketKey: AddonBucket['key'] }) {
  if (bucketKey === 'salsas') {
    return <Droplet className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
  if (bucketKey === 'bebidas') {
    return <Coffee className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
  return <Utensils className="h-4 w-4 shrink-0" aria-hidden="true" />;
}

export function PosItemBuilder({
  product,
  customBuilderEnabled,
  catalogOptions,
  quantity,
  editingLineId,
  initialValue,
  onConfirm,
  onCancel
}: PosItemBuilderProps) {
  const sortedModifierGroups = useMemo(
    () =>
      [...(product.modifierGroups || [])]
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        .map((pmg) => pmg.group)
        .filter((g) => Boolean(g && g.id)),
    [product.modifierGroups]
  );

  const recipe = useMemo(
    () =>
      customBuilderEnabled
        ? resolveProductRecipeConfig(product)
        : { mode: 'direct' as const, totalPieces: 0, rollGroups: [], extraGroups: [] },
    [customBuilderEnabled, product]
  );

  const addonBuckets = useMemo(() => {
    if (!customBuilderEnabled) {
      return [];
    }
    const optsAddons =
      product.optionsJson?.addons !== undefined
        ? Array.isArray(product.optionsJson.addons)
          ? product.optionsJson.addons
          : []
        : null;
    return categorizeSuggestedAddons(optsAddons, catalogOptions);
  }, [catalogOptions, customBuilderEnabled, product.optionsJson?.addons]);

  const allAddonItemsById = useMemo(() => {
    const map = new Map<string, CatalogOptionItemDto>();
    for (const bucket of addonBuckets) {
      for (const item of bucket.items) {
        map.set(item.id, item);
      }
    }
    return map;
  }, [addonBuckets]);

  const [selectedModifierMap, setSelectedModifierMap] = useState<Record<string, string[]>>({});
  const [rollState, setRollState] = useState<Record<string, RollSelection[]>>({});
  const [extraState, setExtraState] = useState<Record<string, string[]>>({});
  const [addonCounts, setAddonCounts] = useState<Record<string, number>>({});
  const [activeAddonTab, setActiveAddonTab] = useState<AddonBucket['key']>('salsas');
  const [notes, setNotes] = useState('');
  const [showValidation, setShowValidation] = useState(false);

  // Initialize / re-initialize when product or editingLineId changes
  useEffect(() => {
    // 1. Modifiers
    const nextModMap: Record<string, string[]> = {};
    const initialMods = Array.isArray(initialValue?.selectedModifiers)
      ? initialValue.selectedModifiers
      : [];

    for (const grp of sortedModifierGroups) {
      const sortedOpts = [...(grp.options || [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
      const matchedIds = initialMods
        .filter((m) => m.groupId === grp.id)
        .map((m) => m.optionId)
        .filter((optId) => sortedOpts.some((o) => o.id === optId));

      if (matchedIds.length > 0) {
        nextModMap[grp.id] = grp.selectionType === 'SINGLE' ? [matchedIds[0]!] : matchedIds;
      } else if (grp.selectionType === 'SINGLE' && grp.minSelect >= 1) {
        const firstAvailable = sortedOpts.find((o) => o.isAvailable !== false);
        nextModMap[grp.id] = firstAvailable ? [firstAvailable.id] : [];
      } else {
        nextModMap[grp.id] = [];
      }
    }
    setSelectedModifierMap(nextModMap);

    // 2. Roll breakdown
    const nextRollState: Record<string, RollSelection[]> = {};
    const initialRolls = Array.isArray(initialValue?.rollBreakdown) ? initialValue.rollBreakdown : [];

    for (const grp of recipe.rollGroups) {
      const rollsCount = Math.max(1, Number(grp.rollsCount) || 1);
      const wrappings = Array.isArray(grp.wrappingChoices) ? grp.wrappingChoices : [];
      const proteins = Array.isArray(grp.proteinChoices) ? grp.proteinChoices : [];
      const groupSavedRolls = initialRolls.filter((r) => r.groupId === grp.id);

      const items: RollSelection[] = [];
      for (let i = 0; i < rollsCount; i += 1) {
        const saved = groupSavedRolls.find((r) => r.rollIndex === i + 1) || groupSavedRolls[i];
        const defaultWrap =
          grp.fixedWrapping ||
          (wrappings[0] ? cleanRollChoiceName(wrappings[0].shortName || wrappings[0].name) : '');
        const defaultProt =
          grp.fixedProtein || (proteins[0] ? cleanRollChoiceName(proteins[0].name) : '');

        items.push({
          wrapping: grp.fixedWrapping
            ? grp.fixedWrapping
            : saved?.wrapping
              ? String(saved.wrapping)
              : defaultWrap,
          protein: grp.fixedProtein
            ? grp.fixedProtein
            : saved?.protein
              ? String(saved.protein)
              : defaultProt
        });
      }
      nextRollState[grp.id] = items;
    }
    setRollState(nextRollState);

    // 3. Extra groups
    const nextExtraState: Record<string, string[]> = {};
    const initialIncluded = Array.isArray(initialValue?.includedExtras)
      ? initialValue.includedExtras
      : [];
    const initialFillings = Array.isArray(initialValue?.selectedFillings)
      ? initialValue.selectedFillings
      : [];

    for (const grp of recipe.extraGroups) {
      const choices = Array.isArray(grp.choices) ? grp.choices : [];
      const fromIncluded = initialIncluded
        .filter((ex) => ex.groupId === grp.id)
        .map((ex) => ex.id)
        .filter((id) => choices.some((c) => c.id === id));
      const fromFillings = initialFillings
        .map((f) => f.id)
        .filter((id) => choices.some((c) => c.id === id));

      const merged = Array.from(new Set([...fromIncluded, ...fromFillings]));
      if (merged.length > 0) {
        nextExtraState[grp.id] = grp.required ? [merged[0]!] : merged;
      } else if (grp.required && choices[0]) {
        nextExtraState[grp.id] = [choices[0].id];
      } else {
        nextExtraState[grp.id] = [];
      }
    }
    setExtraState(nextExtraState);

    // 4. Addons
    const nextAddons: Record<string, number> = {};
    const initialAddons = Array.isArray(initialValue?.selectedAddons) ? initialValue.selectedAddons : [];
    for (const addon of initialAddons) {
      if (!addon?.id) continue;
      nextAddons[addon.id] = Math.min(20, (nextAddons[addon.id] || 0) + 1);
    }
    setAddonCounts(nextAddons);

    setActiveAddonTab(addonBuckets[0]?.key ?? 'salsas');
    setNotes(typeof initialValue?.notes === 'string' ? initialValue.notes : '');
    setShowValidation(false);
  }, [
    product.id,
    editingLineId,
    initialValue,
    sortedModifierGroups,
    recipe.rollGroups,
    recipe.extraGroups,
    addonBuckets
  ]);

  const totalRollsCount = useMemo(
    () => recipe.rollGroups.reduce((acc, g) => acc + Math.max(1, Number(g.rollsCount) || 1), 0),
    [recipe.rollGroups]
  );

  // Shared proteins across multi-roll groups for "Todo X" quick-fill shortcut
  const sharedProteinShortcuts = useMemo(() => {
    if (!(totalRollsCount > 1 && recipe.rollGroups.length > 1)) {
      return [];
    }
    const counts = new Map<string, number>();
    for (const grp of recipe.rollGroups) {
      const seenInGroup = new Set<string>();
      for (const p of grp.proteinChoices || []) {
        const clean = cleanRollChoiceName(p.name);
        if (clean && !seenInGroup.has(clean)) {
          seenInGroup.add(clean);
          counts.set(clean, (counts.get(clean) || 0) + 1);
        }
      }
    }
    return Array.from(counts.entries())
      .filter(([, groupAppearances]) => groupAppearances >= 2)
      .map(([name]) => name);
  }, [recipe.rollGroups, totalRollsCount]);

  const handleToggleModifierOption = (
    groupId: string,
    selectionType: 'SINGLE' | 'MULTIPLE',
    minSelect: number,
    maxSelect: number,
    optionId: string
  ) => {
    setSelectedModifierMap((prev) => {
      const current = prev[groupId] ?? [];
      if (selectionType === 'SINGLE') {
        if (current.includes(optionId)) {
          return minSelect === 0 ? { ...prev, [groupId]: [] } : prev;
        }
        return { ...prev, [groupId]: [optionId] };
      }

      if (current.includes(optionId)) {
        return { ...prev, [groupId]: current.filter((id) => id !== optionId) };
      }
      if (maxSelect > 0 && current.length >= maxSelect) {
        return prev;
      }
      return { ...prev, [groupId]: [...current, optionId] };
    });
  };

  const handleRollChoice = (
    groupId: string,
    rollIdx: number,
    field: 'wrapping' | 'protein',
    value: string
  ) => {
    setRollState((prev) => {
      const list = [...(prev[groupId] ?? [])];
      const existing = list[rollIdx] ?? { wrapping: '', protein: '' };
      list[rollIdx] = { ...existing, [field]: value };
      return { ...prev, [groupId]: list };
    });
  };

  const handleApplyGroupToAll = (groupId: string) => {
    setRollState((prev) => {
      const list = prev[groupId] ?? [];
      const first = list[0];
      if (!first || list.length <= 1) {
        return prev;
      }
      return {
        ...prev,
        [groupId]: list.map(() => ({ wrapping: first.wrapping, protein: first.protein }))
      };
    });
  };

  const handleApplyGlobalProtein = (proteinName: string) => {
    setRollState((prev) => {
      const next: Record<string, RollSelection[]> = { ...prev };
      for (const grp of recipe.rollGroups) {
        if (grp.fixedProtein) continue;
        const choices = grp.proteinChoices || [];
        const match = choices.find((p) => cleanRollChoiceName(p.name) === proteinName);
        if (!match) continue;
        const clean = cleanRollChoiceName(match.name);
        const list = next[grp.id] ?? [];
        next[grp.id] = list.map((r) => ({ ...r, protein: clean }));
      }
      return next;
    });
  };

  const handleToggleExtraChoice = (
    groupId: string,
    choiceId: string,
    isRequired: boolean,
    maxSelections?: number
  ) => {
    setExtraState((prev) => {
      const current = prev[groupId] ?? [];
      if (isRequired) {
        return { ...prev, [groupId]: [choiceId] };
      }
      if (current.includes(choiceId)) {
        return { ...prev, [groupId]: current.filter((id) => id !== choiceId) };
      }
      if (maxSelections && maxSelections > 0 && current.length >= maxSelections) {
        return prev;
      }
      return { ...prev, [groupId]: [...current, choiceId] };
    });
  };

  const handleAddonDelta = (addonId: string, delta: number) => {
    setAddonCounts((prev) => {
      const current = prev[addonId] || 0;
      const nextQty = Math.max(0, Math.min(20, current + delta));
      return { ...prev, [addonId]: nextQty };
    });
  };

  // Compute structured selections & live pricing
  const computedPayload = useMemo((): PosBuilderCommitPayload => {
    const selectedModifiers: SelectedModifierSelection[] = [];
    let modifierExtra = 0;

    for (const grp of sortedModifierGroups) {
      const chosenIds = selectedModifierMap[grp.id] ?? [];
      for (const optId of chosenIds) {
        const opt = (grp.options || []).find((o) => o.id === optId);
        if (!opt) continue;
        const priceDelta = Number(opt.priceDelta) || 0;
        modifierExtra += priceDelta;
        selectedModifiers.push({
          groupId: grp.id,
          groupName: grp.name,
          optionId: opt.id,
          optionName: opt.name,
          priceDelta
        });
      }
    }

    const rollBreakdown: RollBreakdownEntry[] = [];
    for (const grp of recipe.rollGroups) {
      const rolls = rollState[grp.id] ?? [];
      rolls.forEach((roll, idx) => {
        rollBreakdown.push({
          groupId: grp.id,
          groupLabel: grp.label,
          shortLabel: grp.shortLabel || grp.label,
          rollIndex: idx + 1,
          wrapping: roll.wrapping,
          protein: roll.protein
        });
      });
    }

    const includedExtras: IncludedExtraEntry[] = [];
    const selectedFillings: SelectedOptionRef[] = [];
    let fillingExtra = 0;

    for (const grp of recipe.extraGroups) {
      const chosenIds = extraState[grp.id] ?? [];
      for (const cId of chosenIds) {
        const choice = (grp.choices || []).find((c) => c.id === cId);
        if (!choice) continue;
        const price = Number(choice.price) || 0;
        fillingExtra += price;
        if (grp.required && price === 0) {
          includedExtras.push({
            groupId: grp.id,
            groupLabel: grp.shortLabel || grp.label,
            id: choice.id,
            name: choice.name
          });
        }
        selectedFillings.push({
          id: choice.id,
          name: choice.name,
          price
        });
      }
    }

    const selectedAddons: SelectedOptionRef[] = [];
    let addonExtra = 0;
    for (const [addonId, count] of Object.entries(addonCounts)) {
      if (!count || count <= 0) continue;
      const item = allAddonItemsById.get(addonId);
      if (!item) continue;
      const price = Number(item.price) || 0;
      addonExtra += price * count;
      for (let i = 0; i < count; i += 1) {
        selectedAddons.push({
          id: item.id,
          name: item.name,
          price
        });
      }
    }

    const basePrice = Number(product.price) || 0;
    const unitExtraPrice = modifierExtra + fillingExtra + addonExtra;
    const unitPrice = basePrice + unitExtraPrice;

    return {
      productId: product.id,
      productName: product.name,
      basePrice,
      unitExtraPrice,
      unitPrice,
      selectedModifiers,
      rollBreakdown,
      includedExtras,
      selectedFillings,
      selectedAddons,
      notes: notes.trim()
    };
  }, [
    addonCounts,
    allAddonItemsById,
    extraState,
    notes,
    product.id,
    product.name,
    product.price,
    recipe.extraGroups,
    recipe.rollGroups,
    rollState,
    selectedModifierMap,
    sortedModifierGroups
  ]);

  const validationErrors = useMemo(() => {
    const errors: string[] = [];
    for (const grp of sortedModifierGroups) {
      const count = (selectedModifierMap[grp.id] ?? []).length;
      const min = Math.max(0, Number(grp.minSelect) || 0);
      const max = Math.max(0, Number(grp.maxSelect) || 0);
      if (count < min) {
        errors.push(`"${grp.name}" requiere al menos ${min} selección(es).`);
      } else if (max > 0 && count > max) {
        errors.push(`"${grp.name}" permite máximo ${max} selección(es).`);
      }
    }
    for (const grp of recipe.extraGroups) {
      const count = (extraState[grp.id] ?? []).length;
      const min = grp.required ? Math.max(1, Number(grp.minSelections) || 1) : Number(grp.minSelections) || 0;
      if (count < min) {
        errors.push(`"${grp.label}" requiere seleccionar una opción.`);
      }
    }
    return errors;
  }, [extraState, recipe.extraGroups, selectedModifierMap, sortedModifierGroups]);

  const modeBadgeLabel = useMemo(() => {
    if (recipe.rollGroups.length > 0) {
      if (recipe.mode === 'multi_roll') {
        return `Armado Roll por Roll · ${recipe.totalPieces || totalRollsCount * 10} piezas`;
      }
      return 'Roll Individual';
    }
    if (recipe.extraGroups.length > 0) {
      return 'Plato Configurable';
    }
    if (sortedModifierGroups.length > 0) {
      return 'Modificadores';
    }
    return 'Producto Directo';
  }, [recipe.extraGroups.length, recipe.mode, recipe.rollGroups.length, recipe.totalPieces, sortedModifierGroups.length, totalRollsCount]);

  const safeQty = Math.max(1, Math.min(50, Number(quantity) || 1));

  const handleConfirmClick = (addAnother: boolean) => {
    if (validationErrors.length > 0) {
      setShowValidation(true);
      return;
    }
    onConfirm(computedPayload, { addAnother });
  };

  const activeBucket = addonBuckets.find((b) => b.key === activeAddonTab) || addonBuckets[0] || null;

  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--color-primary)]/40 bg-[var(--bg-main)] p-4 shadow-[var(--shadow-sm)]">
      {/* Builder Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-color)] pb-3">
        <div className="min-w-0 flex-1">
          <span className="inline-flex items-center rounded-full bg-[var(--color-primary)]/12 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[var(--color-primary-text)]">
            {modeBadgeLabel}
          </span>
          <h3 className="mt-1.5 text-base font-extrabold text-[var(--text-main)]">
            {product.name}
          </h3>
          {product.description && (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">{product.description}</p>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Valor {safeQty > 1 ? `(${safeQty} unid.)` : 'unitario'}
            </p>
            <p className="text-base font-extrabold text-[var(--color-primary-text)]">
              {safeQty > 1
                ? `${safeQty}x ${formatCLP(computedPayload.unitPrice)} = ${formatCLP(
                    computedPayload.unitPrice * safeQty
                  )}`
                : formatCLP(computedPayload.unitPrice)}
            </p>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Cerrar armador de producto"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Section A: SaaS 2.0 N:M Modifier Groups */}
      {sortedModifierGroups.length > 0 && (
        <div className="mt-4 space-y-4">
          {sortedModifierGroups.map((grp) => {
            const chosenIds = selectedModifierMap[grp.id] ?? [];
            const isSingle = grp.selectionType === 'SINGLE';
            const minSel = Math.max(0, Number(grp.minSelect) || 0);
            const maxSel = Math.max(0, Number(grp.maxSelect) || 0);
            const sortedOpts = [...(grp.options || [])].sort(
              (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
            );
            const visibleOpts = sortedOpts.filter(
              (opt) => opt.isAvailable !== false || chosenIds.includes(opt.id)
            );

            return (
              <div
                key={grp.id}
                className="rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold text-[var(--text-main)]">{grp.name}</p>
                  <div className="flex items-center gap-1.5 text-[11px] font-bold">
                    <span
                      className={`rounded-full px-2 py-0.5 ${
                        minSel > 0
                          ? 'bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                      }`}
                    >
                      {minSel > 0 ? 'Obligatorio' : 'Opcional'}
                    </span>
                    <span className="text-[var(--text-muted)]">
                      {isSingle
                        ? 'Elige 1'
                        : maxSel > 0
                          ? `${minSel}-${maxSel} opciones`
                          : minSel > 0
                            ? `Mín. ${minSel}`
                            : 'Múltiple'}
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap gap-2">
                  {visibleOpts.map((opt) => {
                    const isSelected = chosenIds.includes(opt.id);
                    const maxReached = !isSingle && maxSel > 0 && chosenIds.length >= maxSel && !isSelected;
                    const disabled = (!isSelected && opt.isAvailable === false) || maxReached;
                    const delta = Number(opt.priceDelta) || 0;

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={disabled}
                        aria-pressed={isSelected}
                        onClick={() =>
                          handleToggleModifierOption(grp.id, grp.selectionType, minSel, maxSel, opt.id)
                        }
                        className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] border px-3 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                          isSelected
                            ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                            : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                        }`}
                      >
                        {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                        <span>{opt.name}</span>
                        {delta > 0 && (
                          <span className="opacity-90">+{formatCLP(delta)}</span>
                        )}
                        {opt.isAvailable === false && <span className="opacity-75">(Agotado)</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Section B: Legacy RollBuilder */}
      {customBuilderEnabled && (recipe.rollGroups.length > 0 || recipe.extraGroups.length > 0) && (
        <div className="mt-4 space-y-4">
          {sharedProteinShortcuts.length > 0 && (
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[var(--text-main)]">
                <Sparkles className="h-3.5 w-3.5 text-[var(--color-primary-text)]" aria-hidden="true" />
                <span>Atajo rápido toda la promo</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {sharedProteinShortcuts.map((protein) => (
                  <button
                    key={protein}
                    type="button"
                    onClick={() => handleApplyGlobalProtein(protein)}
                    className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                  >
                    Todo {protein}
                  </button>
                ))}
              </div>
            </div>
          )}

          {recipe.rollGroups.map((grp: ExtendedRecipeRollGroupDto) => {
            const rolls = rollState[grp.id] ?? [];
            const wrappings = Array.isArray(grp.wrappingChoices) ? grp.wrappingChoices : [];
            const proteins = Array.isArray(grp.proteinChoices) ? grp.proteinChoices : [];

            return (
              <div
                key={grp.id}
                className="rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-[var(--text-main)]">{grp.label}</p>
                    {grp.piecesPerRoll && (
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {rolls.length} roll(s) · {grp.piecesPerRoll} piezas c/u
                      </p>
                    )}
                  </div>
                  {rolls.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleApplyGroupToAll(grp.id)}
                      className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-xs font-bold text-[var(--color-primary-text)] hover:bg-[var(--bg-elevated)]"
                    >
                      Aplicar a todos los rolls de este bloque
                    </button>
                  )}
                </div>

                <div className="mt-3 space-y-3">
                  {rolls.map((roll, rIdx) => (
                    <div
                      key={`${grp.id}-${rIdx}`}
                      className="rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] p-2.5"
                    >
                      <p className="mb-2 text-xs font-extrabold uppercase tracking-wide text-[var(--text-muted)]">
                        {rolls.length > 1 ? `Roll ${rIdx + 1}` : 'Armado del Roll'}
                      </p>

                      {wrappings.length > 0 && !grp.fixedWrapping && (
                        <div className="mb-2">
                          <p className="mb-1 text-[11px] font-semibold text-[var(--text-muted)]">
                            {grp.wrappingLabel || 'Envoltura'}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {wrappings.map((w) => {
                              const clean = cleanRollChoiceName(w.shortName || w.name);
                              const active = roll.wrapping === clean;
                              return (
                                <button
                                  key={w.id}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => handleRollChoice(grp.id, rIdx, 'wrapping', clean)}
                                  className={`inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border px-3 text-xs font-bold transition-colors ${
                                    active
                                      ? 'border-[var(--color-secondary)] bg-[var(--color-secondary)] text-[var(--color-secondary-foreground)]'
                                      : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                                  }`}
                                >
                                  {clean}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {proteins.length > 0 && !grp.fixedProtein && (
                        <div>
                          <p className="mb-1 text-[11px] font-semibold text-[var(--text-muted)]">
                            Proteína / Relleno
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {proteins.map((p) => {
                              const clean = cleanRollChoiceName(p.name);
                              const active = roll.protein === clean;
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => handleRollChoice(grp.id, rIdx, 'protein', clean)}
                                  className={`inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border px-3 text-xs font-bold transition-colors ${
                                    active
                                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                                      : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                                  }`}
                                >
                                  {clean}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}

          {recipe.extraGroups.map((grp) => {
            const chosenIds = extraState[grp.id] ?? [];
            const isRequired = Boolean(grp.required);

            return (
              <div
                key={grp.id}
                className="rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold text-[var(--text-main)]">{grp.label}</p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      isRequired
                        ? 'bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                    }`}
                  >
                    {isRequired ? 'Incluido' : 'Opcional'}
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap gap-2">
                  {(grp.choices || []).map((choice) => {
                    const active = chosenIds.includes(choice.id);
                    const price = Number(choice.price) || 0;
                    return (
                      <button
                        key={choice.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          handleToggleExtraChoice(grp.id, choice.id, isRequired, grp.maxSelections)
                        }
                        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border px-3 text-xs font-bold transition-colors ${
                          active
                            ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                            : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                        }`}
                      >
                        {active && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                        <span>{choice.name}</span>
                        {price > 0 && <span className="opacity-90">+{formatCLP(price)}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Section C: Suggested Addons (3 Tabs) */}
      {customBuilderEnabled && addonBuckets.length > 0 && (
        <div className="mt-4 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-3">
          <p className="text-sm font-bold text-[var(--text-main)]">Agregados sugeridos</p>

          <div role="tablist" aria-label="Categorías de agregados" className="mt-2 flex flex-wrap gap-2">
            {addonBuckets.map((bucket) => {
              const bucketTotal = bucket.items.reduce(
                (acc, item) => acc + (addonCounts[item.id] || 0),
                0
              );
              const isActive = activeBucket?.key === bucket.key;
              return (
                <button
                  key={bucket.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveAddonTab(bucket.key)}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border px-3 text-xs font-bold transition-colors ${
                    isActive
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                      : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <AddonTabIcon bucketKey={bucket.key} />
                  <span>{bucket.title}</span>
                  {bucketTotal > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-main)]'
                      }`}
                    >
                      {bucketTotal}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {activeBucket && (
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {activeBucket.items.map((item) => {
                const count = addonCounts[item.id] || 0;
                const price = Number(item.price) || 0;
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[var(--text-main)]">{item.name}</p>
                      <p className="text-[11px] font-semibold text-[var(--text-muted)]">
                        {price > 0 ? `+${formatCLP(price)}` : 'Incluido'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={count <= 0}
                        onClick={() => handleAddonDelta(item.id, -1)}
                        aria-label={`Quitar ${item.name}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-40"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <span className="min-w-[24px] text-center text-xs font-extrabold text-[var(--text-main)]">
                        {count}
                      </span>
                      <button
                        type="button"
                        disabled={count >= 20}
                        onClick={() => handleAddonDelta(item.id, 1)}
                        aria-label={`Agregar ${item.name}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Section D: Item Kitchen Notes */}
      <div className="mt-4">
        <label
          htmlFor={`pos-builder-notes-${product.id}`}
          className="mb-1 block text-xs font-bold text-[var(--text-main)]"
        >
          Notas especiales para cocina (opcional)
        </label>
        <textarea
          id={`pos-builder-notes-${product.id}`}
          rows={2}
          maxLength={250}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Ej: Sin cebollín, salsa aparte, poco palta..."
          className="w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
        />
      </div>

      {/* Validation Alert */}
      {showValidation && validationErrors.length > 0 && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-3 py-2.5 text-xs font-semibold text-[var(--color-danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <ul className="space-y-0.5">
            {validationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Builder Footer Actions */}
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-color)] pt-3">
        {!editingLineId && (
          <button
            type="button"
            onClick={() => handleConfirmClick(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Agregar otro producto/promo</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => handleConfirmClick(false)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-xs font-bold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)]"
        >
          <Check className="h-4 w-4" aria-hidden="true" />
          <span>
            {editingLineId ? 'Actualizar ítem en la comanda' : 'Confirmar ítem en la comanda'}
          </span>
        </button>
      </div>
    </div>
  );
}
