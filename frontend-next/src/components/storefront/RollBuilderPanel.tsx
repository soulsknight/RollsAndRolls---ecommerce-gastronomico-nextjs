'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Coffee,
  Copy,
  Droplets,
  Layers,
  Minus,
  Plus,
  Sparkles,
  Utensils
} from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import type {
  CatalogOptionItemDto,
  CatalogOptionsDto,
  IncludedExtraEntry,
  ProductDto,
  RecipeConfigDto,
  RecipeExtraGroupDto,
  RecipeRollGroupDto,
  RollBreakdownEntry,
  SelectedOptionRef
} from '@/types/api';

export interface ExtendedRecipeRollGroup extends RecipeRollGroupDto {
  fixedWrapping?: string;
  fixedProtein?: string;
  wrappingLabel?: string;
}

export interface ExtendedRecipeConfig {
  mode: RecipeConfigDto['mode'];
  totalPieces: number;
  rollGroups: ExtendedRecipeRollGroup[];
  extraGroups: RecipeExtraGroupDto[];
}

export interface RollBuilderOutput {
  rollBreakdown: RollBreakdownEntry[];
  includedExtras: IncludedExtraEntry[];
  selectedFillings: SelectedOptionRef[];
  selectedAddons: SelectedOptionRef[];
  extraDelta: number;
}

interface RollSlotState {
  rollIndex: number;
  wrappingId: string;
  wrapping: string;
  proteinId: string;
  protein: string;
}

type AddonBucketKey = 'salsas' | 'bebidas' | 'antojos';

interface AddonBucket {
  key: AddonBucketKey;
  title: string;
  items: CatalogOptionItemDto[];
}

export function cleanChoiceName(rawName = ''): string {
  return String(rawName || '')
    .replace(/^Envoltura\s+/i, '')
    .replace(/^Proteína:\s*/i, '')
    .replace(/^Relleno\s+/i, '')
    .trim();
}

export function resolveProductRecipeConfig(
  product: ProductDto | null | undefined,
  customBuilderActive = true
): ExtendedRecipeConfig {
  if (!product || !customBuilderActive) {
    return { mode: 'direct', totalPieces: 0, rollGroups: [], extraGroups: [] };
  }

  const opts =
    product.optionsJson && typeof product.optionsJson === 'object' ? product.optionsJson : null;
  if (opts?.recipeConfig && typeof opts.recipeConfig === 'object') {
    const rc = opts.recipeConfig as Omit<RecipeConfigDto, 'rollGroups'> & {
      rollGroups?: ExtendedRecipeRollGroup[];
    };
    return {
      mode: rc.mode || 'direct',
      totalPieces: Number(rc.totalPieces) || 0,
      rollGroups: Array.isArray(rc.rollGroups) ? rc.rollGroups : [],
      extraGroups: Array.isArray(rc.extraGroups) ? rc.extraGroups : []
    };
  }

  const fillings = Array.isArray(opts?.fillings) ? opts.fillings : [];
  if (!product.allowIngredientSwap && fillings.length === 0) {
    return { mode: 'direct', totalPieces: 0, rollGroups: [], extraGroups: [] };
  }

  const freeWrappings: CatalogOptionItemDto[] = [];
  const freeProteins: CatalogOptionItemDto[] = [];
  const paidUpgrades: CatalogOptionItemDto[] = [];

  for (const filling of fillings) {
    if (!filling || !filling.id) {
      continue;
    }
    const price = Number(filling.price) || 0;
    if (price > 0) {
      paidUpgrades.push({ id: filling.id, name: filling.name, price });
      continue;
    }
    const isWrap =
      filling.modalCategory === 'Envolturas' ||
      String(filling.id).startsWith('env-') ||
      /^envoltura/i.test(String(filling.name || ''));
    if (isWrap) {
      freeWrappings.push({
        id: filling.id,
        name: cleanChoiceName(filling.shortName || filling.name),
        price: 0
      });
    } else {
      freeProteins.push({
        id: filling.id,
        name: cleanChoiceName(filling.name),
        price: 0
      });
    }
  }

  const rollGroups: ExtendedRecipeRollGroup[] = [];
  if (freeWrappings.length > 0 || freeProteins.length > 0) {
    rollGroups.push({
      id: `grp-fallback-${product.id || 'prod'}`,
      label: `1x ${product.name || 'Roll'}`,
      shortLabel: String(product.name || 'ROLL')
        .toUpperCase()
        .slice(0, 24),
      rollsCount: 1,
      piecesPerRoll: 10,
      ...(freeWrappings.length > 0 ? { wrappingChoices: freeWrappings } : {}),
      ...(freeProteins.length > 0 ? { proteinChoices: freeProteins } : {})
    });
  }

  const extraGroups: RecipeExtraGroupDto[] =
    paidUpgrades.length > 0
      ? [
          {
            id: `upg-fallback-${product.id || 'prod'}`,
            label: 'Upgrades opcionales',
            shortLabel: 'Upgrade',
            required: false,
            minSelections: 0,
            maxSelections: paidUpgrades.length,
            choices: paidUpgrades
          }
        ]
      : [];

  return {
    mode:
      paidUpgrades.length > 0 ? 'combo_upgrade' : rollGroups.length > 0 ? 'single_roll' : 'direct',
    totalPieces: rollGroups.length * 10,
    rollGroups,
    extraGroups
  };
}

export function categorizeSuggestedAddons(
  addons: CatalogOptionItemDto[],
  catalogOptions: CatalogOptionsDto | null,
  titles: { sauces: string; drinks: string; sides: string }
): AddonBucket[] {
  const buckets: Record<AddonBucketKey, AddonBucket> = {
    salsas: { key: 'salsas', title: titles.sauces, items: [] },
    bebidas: { key: 'bebidas', title: titles.drinks, items: [] },
    antojos: { key: 'antojos', title: titles.sides, items: [] }
  };

  const sourceList =
    Array.isArray(addons) && addons.length > 0
      ? addons
      : Array.isArray(catalogOptions?.addons)
        ? catalogOptions.addons
        : [];

  for (const item of sourceList) {
    if (!item || !item.id) {
      continue;
    }
    const rawCat = String(item.modalCategory || item.group || '').toLowerCase();
    const rawName = String(item.name || '').toLowerCase();

    if (rawCat.includes('salsa') || rawName.includes('salsa')) {
      buckets.salsas.items.push(item);
    } else if (
      rawCat.includes('bebida') ||
      rawName.includes('coca') ||
      rawName.includes('bebida') ||
      rawName.includes('jugo')
    ) {
      buckets.bebidas.items.push(item);
    } else {
      buckets.antojos.items.push(item);
    }
  }

  return [buckets.salsas, buckets.bebidas, buckets.antojos].filter((b) => b.items.length > 0);
}

function buildInitialRollState(
  rollGroups: ExtendedRecipeRollGroup[]
): Record<string, RollSlotState[]> {
  const next: Record<string, RollSlotState[]> = {};
  for (const grp of rollGroups) {
    const count = Math.max(1, Number(grp.rollsCount) || 1);
    const wrapChoices = Array.isArray(grp.wrappingChoices) ? grp.wrappingChoices : [];
    const protChoices = Array.isArray(grp.proteinChoices) ? grp.proteinChoices : [];
    const defaultWrap = wrapChoices[0] ?? null;
    const defaultProt = protChoices[0] ?? null;
    const slots: RollSlotState[] = [];

    for (let i = 1; i <= count; i++) {
      slots.push({
        rollIndex: i,
        wrappingId: defaultWrap ? defaultWrap.id : '',
        wrapping: grp.fixedWrapping || (defaultWrap ? cleanChoiceName(defaultWrap.name) : ''),
        proteinId: defaultProt ? defaultProt.id : '',
        protein: grp.fixedProtein || (defaultProt ? cleanChoiceName(defaultProt.name) : '')
      });
    }
    next[grp.id] = slots;
  }
  return next;
}

function buildInitialExtraState(extraGroups: RecipeExtraGroupDto[]): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const eg of extraGroups) {
    const choices = Array.isArray(eg.choices) ? eg.choices : [];
    if (eg.required && choices[0]) {
      next[eg.id] = [choices[0].id];
    } else {
      next[eg.id] = [];
    }
  }
  return next;
}

export interface RollBuilderPanelProps {
  product: ProductDto;
  catalogOptions: CatalogOptionsDto | null;
  customBuilderActive: boolean;
  onChange: (output: RollBuilderOutput) => void;
}

export function RollBuilderPanel({
  product,
  catalogOptions,
  customBuilderActive,
  onChange
}: RollBuilderPanelProps) {
  const { t, formatCurrency } = useI18n();

  const recipe = useMemo(
    () => resolveProductRecipeConfig(product, customBuilderActive),
    [product, customBuilderActive]
  );

  const productAddons = useMemo<CatalogOptionItemDto[]>(() => {
    if (!customBuilderActive) {
      return [];
    }
    const opts =
      product.optionsJson && typeof product.optionsJson === 'object' ? product.optionsJson : null;
    if (opts && opts.addons !== undefined) {
      return Array.isArray(opts.addons) ? opts.addons : [];
    }
    return Array.isArray(catalogOptions?.addons) ? catalogOptions.addons : [];
  }, [catalogOptions?.addons, customBuilderActive, product.optionsJson]);

  const addonBuckets = useMemo(
    () =>
      customBuilderActive
        ? categorizeSuggestedAddons(productAddons, catalogOptions, {
            sauces: t('catalog.upsellSauces'),
            drinks: t('catalog.upsellDrinks'),
            sides: t('catalog.upsellSides')
          })
        : [],
    [catalogOptions, customBuilderActive, productAddons, t]
  );

  const availableAddons = useMemo(() => {
    const map = new Map<string, CatalogOptionItemDto>();
    for (const bucket of addonBuckets) {
      for (const item of bucket.items) {
        if (!map.has(item.id)) {
          map.set(item.id, item);
        }
      }
    }
    return Array.from(map.values());
  }, [addonBuckets]);

  const [rollState, setRollState] = useState<Record<string, RollSlotState[]>>(() =>
    buildInitialRollState(recipe.rollGroups)
  );
  const [extraState, setExtraState] = useState<Record<string, string[]>>(() =>
    buildInitialExtraState(recipe.extraGroups)
  );
  const [addonQtyState, setAddonQtyState] = useState<Record<string, number>>({});
  const [activeAddonTab, setActiveAddonTab] = useState<AddonBucketKey>(
    addonBuckets[0]?.key ?? 'salsas'
  );

  const prevProductKeyRef = useRef<string>('');
  const currentProductKey = `${product.id}:${customBuilderActive ? '1' : '0'}`;

  useEffect(() => {
    if (prevProductKeyRef.current !== currentProductKey) {
      prevProductKeyRef.current = currentProductKey;
      setRollState(buildInitialRollState(recipe.rollGroups));
      setExtraState(buildInitialExtraState(recipe.extraGroups));
      setAddonQtyState({});
      setActiveAddonTab(addonBuckets[0]?.key ?? 'salsas');
    }
  }, [addonBuckets, currentProductKey, recipe.extraGroups, recipe.rollGroups]);

  const computeOutput = useCallback(
    (
      nextRolls: Record<string, RollSlotState[]>,
      nextExtras: Record<string, string[]>,
      nextAddons: Record<string, number>
    ): RollBuilderOutput => {
      if (!customBuilderActive) {
        return {
          rollBreakdown: [],
          includedExtras: [],
          selectedFillings: [],
          selectedAddons: [],
          extraDelta: 0
        };
      }

      const rollBreakdown: RollBreakdownEntry[] = [];
      const includedExtras: IncludedExtraEntry[] = [];
      const selectedFillings: SelectedOptionRef[] = [];
      const selectedAddons: SelectedOptionRef[] = [];
      let extraDelta = 0;

      for (const grp of recipe.rollGroups) {
        const slots = nextRolls[grp.id] ?? [];
        for (const r of slots) {
          rollBreakdown.push({
            groupId: grp.id,
            groupLabel: grp.label,
            shortLabel: grp.shortLabel || grp.label,
            rollIndex: r.rollIndex,
            wrapping: grp.fixedWrapping || r.wrapping || '',
            protein: grp.fixedProtein || r.protein || ''
          });
        }
      }

      for (const eg of recipe.extraGroups) {
        const pickedIds = nextExtras[eg.id] ?? [];
        for (const pid of pickedIds) {
          const choice = (eg.choices ?? []).find((c) => c.id === pid);
          if (!choice) {
            continue;
          }
          const price = Number(choice.price) || 0;
          if (eg.required && price === 0) {
            includedExtras.push({
              groupId: eg.id,
              groupLabel: eg.shortLabel || eg.label,
              id: choice.id,
              name: choice.name
            });
          } else if (price > 0) {
            extraDelta += price;
            selectedFillings.push({
              id: choice.id,
              name: choice.name,
              price
            });
          } else if (rollBreakdown.length === 0) {
            selectedFillings.push({
              id: choice.id,
              name: choice.name,
              price: 0
            });
          } else {
            includedExtras.push({
              groupId: eg.id,
              groupLabel: eg.shortLabel || eg.label,
              id: choice.id,
              name: choice.name
            });
          }
        }
      }

      for (const addon of availableAddons) {
        const qty = Math.min(20, Math.max(0, nextAddons[addon.id] ?? 0));
        const price = Number(addon.price) || 0;
        for (let q = 0; q < qty; q++) {
          extraDelta += price;
          selectedAddons.push({
            id: addon.id,
            name: addon.name,
            price
          });
        }
      }

      return {
        rollBreakdown,
        includedExtras,
        selectedFillings,
        selectedAddons,
        extraDelta
      };
    },
    [availableAddons, customBuilderActive, recipe.extraGroups, recipe.rollGroups]
  );

  useEffect(() => {
    onChange(computeOutput(rollState, extraState, addonQtyState));
  }, [addonQtyState, computeOutput, extraState, onChange, rollState]);

  if (!customBuilderActive) {
    return null;
  }

  const hasRollsSection = recipe.rollGroups.length > 0 || recipe.extraGroups.length > 0;
  const totalRollsCount = recipe.rollGroups.reduce(
    (sum, grp) => sum + (Number(grp.rollsCount) || 0),
    0
  );
  const sharedProteins =
    totalRollsCount > 1 && recipe.rollGroups.length > 1
      ? (recipe.rollGroups[0]?.proteinChoices ?? [])
      : [];
  const firstPiecesPerRoll = Number(recipe.rollGroups[0]?.piecesPerRoll) || 10;

  const selectedAddonsTotalCount = Object.values(addonQtyState).reduce(
    (sum, qty) => sum + qty,
    0
  );
  const activeBucket =
    addonBuckets.find((bucket) => bucket.key === activeAddonTab) ?? addonBuckets[0] ?? null;

  const handleGlobalProtein = (proteinId: string) => {
    setRollState((prev) => {
      const next: Record<string, RollSlotState[]> = { ...prev };
      for (const grp of recipe.rollGroups) {
        const match = (grp.proteinChoices ?? []).find((p) => p.id === proteinId);
        if (!match) {
          continue;
        }
        const cleanName = cleanChoiceName(match.name);
        next[grp.id] = (prev[grp.id] ?? []).map((slot) => ({
          ...slot,
          proteinId: match.id,
          protein: cleanName
        }));
      }
      return next;
    });
  };

  const handleApplyToBlock = (groupId: string) => {
    setRollState((prev) => {
      const slots = prev[groupId] ?? [];
      if (slots.length < 2) {
        return prev;
      }
      const first = slots[0];
      if (!first) {
        return prev;
      }
      return {
        ...prev,
        [groupId]: slots.map((slot, idx) =>
          idx === 0
            ? slot
            : {
                ...slot,
                wrappingId: first.wrappingId,
                wrapping: first.wrapping,
                proteinId: first.proteinId,
                protein: first.protein
              }
        )
      };
    });
  };

  const handleSelectRollWrapping = (
    groupId: string,
    rollIndex: number,
    choice: CatalogOptionItemDto
  ) => {
    const cleanName = cleanChoiceName(choice.name);
    setRollState((prev) => ({
      ...prev,
      [groupId]: (prev[groupId] ?? []).map((slot) =>
        slot.rollIndex === rollIndex
          ? { ...slot, wrappingId: choice.id, wrapping: cleanName }
          : slot
      )
    }));
  };

  const handleSelectRollProtein = (
    groupId: string,
    rollIndex: number,
    choice: CatalogOptionItemDto
  ) => {
    const cleanName = cleanChoiceName(choice.name);
    setRollState((prev) => ({
      ...prev,
      [groupId]: (prev[groupId] ?? []).map((slot) =>
        slot.rollIndex === rollIndex
          ? { ...slot, proteinId: choice.id, protein: cleanName }
          : slot
      )
    }));
  };

  const handleToggleExtra = (extraGroup: RecipeExtraGroupDto, choiceId: string) => {
    setExtraState((prev) => {
      const current = prev[extraGroup.id] ?? [];
      if (extraGroup.required) {
        return { ...prev, [extraGroup.id]: [choiceId] };
      }
      if (current.includes(choiceId)) {
        return {
          ...prev,
          [extraGroup.id]: current.filter((id) => id !== choiceId)
        };
      }
      if (extraGroup.maxSelections === 1) {
        return { ...prev, [extraGroup.id]: [choiceId] };
      }
      if (
        typeof extraGroup.maxSelections === 'number' &&
        extraGroup.maxSelections > 1 &&
        current.length >= extraGroup.maxSelections
      ) {
        return prev;
      }
      return { ...prev, [extraGroup.id]: [...current, choiceId] };
    });
  };

  const handleAddonDelta = (addonId: string, delta: number) => {
    setAddonQtyState((prev) => {
      const curr = prev[addonId] ?? 0;
      const nextVal = Math.min(20, Math.max(0, curr + delta));
      if (nextVal === 0) {
        const rest = { ...prev };
        delete rest[addonId];
        return rest;
      }
      return { ...prev, [addonId]: nextVal };
    });
  };

  if (!hasRollsSection && addonBuckets.length === 0) {
    return null;
  }

  return (
    <div className="space-y-5">
      {/* Section 1: Roll-by-Roll & ExtraGroups */}
      {hasRollsSection && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-[var(--text-main)]">
                {t('catalog.rollBuilderSectionTitle')}
              </h3>
              {totalRollsCount > 1 && (
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  {t('catalog.rollBuilderSummaryMeta', {
                    rolls: totalRollsCount,
                    pieces: recipe.totalPieces || totalRollsCount * firstPiecesPerRoll
                  })}
                </p>
              )}
            </div>

            <span className="inline-flex items-center rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-bold text-[var(--text-main)]">
              {totalRollsCount > 1
                ? t('catalog.rollBuilderPiecesPerRoll', { pieces: firstPiecesPerRoll })
                : t('catalog.rollBuilderCustomizable')}
            </span>
          </div>

          {/* Global "Todo [Proteína]" Shortcut */}
          {sharedProteins.length > 0 && (
            <div className="space-y-2 rounded-[var(--radius-md)] border border-dashed border-[var(--color-primary)]/40 bg-[var(--color-primary)]/5 p-3">
              <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--color-primary-text)]">
                <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t('catalog.globalProteinShortcut')}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {sharedProteins.map((prot) => (
                  <button
                    key={prot.id}
                    type="button"
                    onClick={() => handleGlobalProtein(prot.id)}
                    className="inline-flex min-h-[44px] items-center rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 text-xs font-bold text-[var(--text-main)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)]"
                  >
                    {t('catalog.allProteinChip', { protein: cleanChoiceName(prot.name) })}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Roll Groups */}
          <div className="space-y-3">
            {recipe.rollGroups.map((grp) => {
              const slots = rollState[grp.id] ?? [];
              const wrapChoices = Array.isArray(grp.wrappingChoices) ? grp.wrappingChoices : [];
              const protChoices = Array.isArray(grp.proteinChoices) ? grp.proteinChoices : [];
              const count = slots.length;
              const fixedMeta = [
                grp.fixedWrapping
                  ? `${t('catalog.wrappingLabel')}: ${grp.fixedWrapping}`
                  : '',
                grp.fixedProtein
                  ? `${t('catalog.proteinLabel')}: ${grp.fixedProtein}`
                  : ''
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <div
                  key={grp.id}
                  className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)]/65 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-[var(--text-main)]">{grp.label}</p>
                      {fixedMeta && (
                        <p className="text-xs font-medium text-[var(--text-muted)]">
                          {fixedMeta}
                        </p>
                      )}
                    </div>

                    {count > 1 && (
                      <button
                        type="button"
                        onClick={() => handleApplyToBlock(grp.id)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-bold text-[var(--color-primary-text)] transition-colors hover:border-[var(--color-primary)]"
                      >
                        <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{t('catalog.applyToAllBlockRolls')}</span>
                      </button>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {slots.map((slot) => (
                      <div
                        key={`${grp.id}-roll-${slot.rollIndex}`}
                        className="space-y-2.5 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold uppercase tracking-wide text-[var(--text-main)]">
                            {count > 1
                              ? t('catalog.rollLabel', { index: slot.rollIndex })
                              : t('catalog.selectionLabel')}
                          </span>
                          {Number(grp.piecesPerRoll) >= 10 && (
                            <span className="inline-flex items-center rounded-[var(--radius-full)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-bold text-[var(--text-muted)]">
                              {t('catalog.piecesBadge', {
                                count: Number(grp.piecesPerRoll) || 10
                              })}
                            </span>
                          )}
                        </div>

                        {wrapChoices.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-xs font-semibold text-[var(--text-muted)]">
                              {grp.wrappingLabel || t('catalog.wrappingLabel')}:
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {wrapChoices.map((wrapChoice) => {
                                const cleanName = cleanChoiceName(wrapChoice.name);
                                const isActive = slot.wrappingId === wrapChoice.id;
                                return (
                                  <button
                                    key={wrapChoice.id}
                                    type="button"
                                    aria-pressed={isActive}
                                    onClick={() =>
                                      handleSelectRollWrapping(
                                        grp.id,
                                        slot.rollIndex,
                                        wrapChoice
                                      )
                                    }
                                    className={`inline-flex min-h-[44px] items-center rounded-[var(--radius-full)] border px-3 text-xs font-semibold transition-colors ${
                                      isActive
                                        ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)] shadow-xs'
                                        : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-main)] hover:border-[var(--color-primary)]/60'
                                    }`}
                                  >
                                    {cleanName}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {protChoices.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-xs font-semibold text-[var(--text-muted)]">
                              {t('catalog.proteinLabel')}:
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {protChoices.map((protChoice) => {
                                const cleanName = cleanChoiceName(protChoice.name);
                                const isActive = slot.proteinId === protChoice.id;
                                return (
                                  <button
                                    key={protChoice.id}
                                    type="button"
                                    aria-pressed={isActive}
                                    onClick={() =>
                                      handleSelectRollProtein(
                                        grp.id,
                                        slot.rollIndex,
                                        protChoice
                                      )
                                    }
                                    className={`inline-flex min-h-[44px] items-center rounded-[var(--radius-full)] border px-3 text-xs font-semibold transition-colors ${
                                      isActive
                                        ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)] shadow-xs'
                                        : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-main)] hover:border-[var(--color-primary)]/60'
                                    }`}
                                  >
                                    {cleanName}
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

            {/* Extra Groups (Required Included vs Optional Paid Upgrades) */}
            {recipe.extraGroups.map((eg) => {
              const picked = extraState[eg.id] ?? [];
              return (
                <div
                  key={eg.id}
                  className="space-y-2.5 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)]/65 p-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-[var(--text-main)]">{eg.label}</p>
                      <p className="text-xs text-[var(--text-muted)]">
                        {eg.required
                          ? t('catalog.includedFreeHint')
                          : t('catalog.paidUpgradeHint')}
                      </p>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center rounded-[var(--radius-full)] px-2.5 py-0.5 text-[11px] font-bold ${
                        eg.required
                          ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                          : 'border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                      }`}
                    >
                      {eg.required ? t('common.included') : t('common.optional')}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {(eg.choices ?? []).map((choice) => {
                      const isActive = picked.includes(choice.id);
                      const price = Number(choice.price) || 0;
                      const hasEmbeddedPrice = /\(\+\s*\$/.test(choice.name);
                      const labelText =
                        price > 0 && !hasEmbeddedPrice
                          ? `${choice.name} (+${formatCurrency(price)})`
                          : choice.name;

                      return (
                        <button
                          key={choice.id}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => handleToggleExtra(eg, choice.id)}
                          className={`inline-flex min-h-[44px] items-center rounded-[var(--radius-full)] border px-3.5 text-xs font-semibold transition-colors ${
                            isActive
                              ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)] shadow-xs'
                              : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] hover:border-[var(--color-primary)]/60'
                          }`}
                        >
                          {labelText}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Section 2: 3-Tab Upsell Addons */}
      {addonBuckets.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-[var(--text-main)]">
              <Sparkles
                className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]"
                aria-hidden="true"
              />
              <span>{t('catalog.upsellExtras')}</span>
            </h3>
            <span className="inline-flex items-center rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--text-muted)]">
              {selectedAddonsTotalCount > 0
                ? t('catalog.upsellCountBadge', { count: selectedAddonsTotalCount })
                : t('common.optional')}
            </span>
          </div>

          <div
            role="tablist"
            aria-label={t('catalog.upsellExtras')}
            className="flex flex-wrap gap-2"
          >
            {addonBuckets.map((bucket) => {
              const bucketCount = bucket.items.reduce(
                (sum, item) => sum + (addonQtyState[item.id] ?? 0),
                0
              );
              const isSelected = bucket.key === activeBucket?.key;
              const BucketIcon =
                bucket.key === 'salsas'
                  ? Droplets
                  : bucket.key === 'bebidas'
                    ? Coffee
                    : Utensils;

              return (
                <button
                  key={bucket.key}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveAddonTab(bucket.key)}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-full)] border px-3.5 text-xs font-bold transition-colors ${
                    isSelected
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                      : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-main)] hover:border-[var(--color-primary)]/60'
                  }`}
                >
                  <BucketIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{bucket.title}</span>
                  {bucketCount > 0 && (
                    <span
                      className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold ${
                        isSelected
                          ? 'bg-[var(--color-primary-foreground)] text-[var(--color-primary)]'
                          : 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                      }`}
                    >
                      {bucketCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {activeBucket && (
            <div role="tabpanel" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {activeBucket.items.map((addon) => {
                const qty = addonQtyState[addon.id] ?? 0;
                return (
                  <div
                    key={addon.id}
                    className={`flex items-center justify-between gap-2 rounded-[var(--radius-md)] border p-2.5 transition-colors ${
                      qty > 0
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/8'
                        : 'border-[var(--border-color)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1 pl-1">
                      <p className="truncate text-xs font-bold text-[var(--text-main)]">
                        {addon.name}
                      </p>
                      <p className="text-xs font-semibold text-[var(--color-primary-text)]">
                        +{formatCurrency(Number(addon.price) || 0)}
                      </p>
                    </div>

                    <div className="inline-flex shrink-0 items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)]">
                      <button
                        type="button"
                        disabled={qty === 0}
                        onClick={() => handleAddonDelta(addon.id, -1)}
                        aria-label={t('catalog.upsellRemoveAria', { name: addon.name })}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-main)] transition-colors hover:bg-[var(--bg-surface)] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <span className="min-w-[24px] text-center text-xs font-extrabold text-[var(--text-main)]">
                        {qty}
                      </span>
                      <button
                        type="button"
                        disabled={qty >= 20}
                        onClick={() => handleAddonDelta(addon.id, 1)}
                        aria-label={t('catalog.upsellAddAria', { name: addon.name })}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--color-primary-text)] transition-colors hover:bg-[var(--bg-surface)] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
