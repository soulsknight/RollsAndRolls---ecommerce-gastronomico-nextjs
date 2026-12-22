'use client';

import { AlertCircle, Check, SlidersHorizontal } from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import type { TranslationKey } from '@/i18n';
import type {
  ModifierGroupDto,
  ModifierOptionDto,
  ProductModifierGroupDto,
  SelectedModifierSelection
} from '@/types/api';

export interface ModifierGroupsPanelProps {
  modifierGroups: ProductModifierGroupDto[];
  selections: Record<string, string[]>;
  errors: Record<string, string>;
  onToggleOption: (group: ModifierGroupDto, option: ModifierOptionDto) => void;
}

export function sortProductModifierGroups(
  groups: ProductModifierGroupDto[] | undefined
): ProductModifierGroupDto[] {
  if (!Array.isArray(groups) || groups.length === 0) {
    return [];
  }
  return [...groups].sort((a, b) => {
    const orderDiff = (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    if (orderDiff !== 0) {
      return orderDiff;
    }
    return (a.group?.sortOrder ?? 0) - (b.group?.sortOrder ?? 0);
  });
}

export function getSortedGroupOptions(group: ModifierGroupDto): ModifierOptionDto[] {
  if (!Array.isArray(group.options) || group.options.length === 0) {
    return [];
  }
  return [...group.options].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}

export function validateModifierSelections(
  modifierGroups: ProductModifierGroupDto[],
  selections: Record<string, string[]>,
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string
): Record<string, string> {
  const nextErrors: Record<string, string> = {};
  const sortedGroups = sortProductModifierGroups(modifierGroups);

  for (const assignment of sortedGroups) {
    const group = assignment.group;
    if (!group) {
      continue;
    }
    const availableOptionIds = new Set(
      getSortedGroupOptions(group)
        .filter((opt) => opt.isAvailable !== false)
        .map((opt) => opt.id)
    );
    const picked = (selections[group.id] ?? []).filter((id) => availableOptionIds.has(id));
    const count = picked.length;

    if (group.minSelect >= 1 && count === 0) {
      nextErrors[group.id] = t('catalog.validationRequiredMissing', { group: group.name });
    } else if (count < group.minSelect) {
      nextErrors[group.id] = t('catalog.validationMinNotMet', {
        min: group.minSelect,
        group: group.name
      });
    } else if (group.maxSelect >= 1 && count > group.maxSelect) {
      nextErrors[group.id] = t('catalog.validationMaxExceeded', {
        max: group.maxSelect,
        group: group.name
      });
    }
  }

  return nextErrors;
}

export function buildSelectedModifierPayload(
  modifierGroups: ProductModifierGroupDto[],
  selections: Record<string, string[]>
): SelectedModifierSelection[] {
  const result: SelectedModifierSelection[] = [];
  const sortedGroups = sortProductModifierGroups(modifierGroups);

  for (const assignment of sortedGroups) {
    const group = assignment.group;
    if (!group) {
      continue;
    }
    const pickedIds = new Set(selections[group.id] ?? []);
    const sortedOptions = getSortedGroupOptions(group);

    for (const option of sortedOptions) {
      if (option.isAvailable === false) {
        continue;
      }
      if (pickedIds.has(option.id)) {
        result.push({
          groupId: group.id,
          groupName: group.name,
          optionId: option.id,
          optionName: option.name,
          priceDelta: Number(option.priceDelta) || 0
        });
      }
    }
  }

  return result;
}

export function ModifierGroupsPanel({
  modifierGroups,
  selections,
  errors,
  onToggleOption
}: ModifierGroupsPanelProps) {
  const { t, formatCurrency } = useI18n();
  const sortedGroups = sortProductModifierGroups(modifierGroups);

  if (sortedGroups.length === 0) {
    return null;
  }

  const getGroupHint = (group: ModifierGroupDto): string => {
    if (group.selectionType === 'SINGLE') {
      return t('catalog.singleSelectHint');
    }
    if (group.minSelect > 0 && group.minSelect === group.maxSelect) {
      return t('catalog.exactSelectHint', { count: group.minSelect });
    }
    if (group.minSelect > 0 && group.maxSelect > group.minSelect) {
      return t('catalog.minMaxHint', { min: group.minSelect, max: group.maxSelect });
    }
    if (group.minSelect > 0) {
      return t('catalog.minSelectHint', { min: group.minSelect });
    }
    return t('catalog.upToSelectHint', { max: group.maxSelect || 1 });
  };

  return (
    <section aria-label={t('catalog.modifiersSectionTitle')} className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-[var(--text-main)]">
          <SlidersHorizontal
            className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]"
            aria-hidden="true"
          />
          <span>{t('catalog.modifiersSectionTitle')}</span>
        </h3>
      </div>

      <div className="space-y-3">
        {sortedGroups.map((assignment) => {
          const group = assignment.group;
          if (!group) {
            return null;
          }

          const isRequired = group.minSelect >= 1;
          const pickedIds = selections[group.id] ?? [];
          const groupError = errors[group.id];
          const options = getSortedGroupOptions(group);
          const isSingle = group.selectionType === 'SINGLE';

          return (
            <div
              key={group.id}
              id={`modifier-group-${group.id}`}
              className={`space-y-2.5 rounded-[var(--radius-md)] border p-3.5 transition-colors ${
                groupError
                  ? 'border-[var(--color-danger)] bg-[var(--color-danger-bg)]/40'
                  : 'border-[var(--border-color)] bg-[var(--bg-elevated)]/65'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[var(--text-main)]">{group.name}</p>
                  <p className="text-xs text-[var(--text-muted)]">{getGroupHint(group)}</p>
                </div>

                <span
                  className={`inline-flex shrink-0 items-center rounded-[var(--radius-full)] px-2.5 py-0.5 text-[11px] font-bold ${
                    isRequired
                      ? 'bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]'
                      : 'border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                  }`}
                >
                  {isRequired ? t('catalog.requiredGroup') : t('catalog.optionalGroup')}
                </span>
              </div>

              <div
                role={isSingle ? 'radiogroup' : 'group'}
                aria-label={group.name}
                className="grid grid-cols-1 gap-2 sm:grid-cols-2"
              >
                {options.map((option) => {
                  const isUnavailable = option.isAvailable === false;
                  const isSelected = !isUnavailable && pickedIds.includes(option.id);
                  const delta = Number(option.priceDelta) || 0;

                  return (
                    <button
                      key={option.id}
                      type="button"
                      disabled={isUnavailable}
                      role={isSingle ? 'radio' : 'checkbox'}
                      aria-checked={isSelected}
                      onClick={() => onToggleOption(group, option)}
                      className={`flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-[var(--radius-md)] border px-3 py-2 text-left text-xs font-semibold transition-all ${
                        isUnavailable
                          ? 'cursor-not-allowed border-[var(--border-color)] bg-[var(--bg-surface)]/50 text-[var(--text-muted)] opacity-55'
                          : isSelected
                            ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--text-main)] shadow-xs'
                            : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] hover:border-[var(--color-primary)]/60'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center border ${
                            isSingle ? 'rounded-full' : 'rounded-[4px]'
                          } ${
                            isSelected
                              ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                              : 'border-[var(--border-color)] bg-[var(--bg-elevated)]'
                          }`}
                        >
                          {isSelected && <Check className="h-3 w-3" strokeWidth={3} />}
                        </span>
                        <span className="break-words">{option.name}</span>
                      </span>

                      <span className="shrink-0 text-xs font-bold">
                        {isUnavailable ? (
                          <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                            {t('catalog.optionUnavailable')}
                          </span>
                        ) : delta > 0 ? (
                          <span className="text-[var(--color-primary-text)]">
                            +{formatCurrency(delta)}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>

              {groupError && (
                <p
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-danger)]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{groupError}</span>
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
