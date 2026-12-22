import es from './dictionaries/es';
import en from './dictionaries/en';
import pt from './dictionaries/pt';
import ht from './dictionaries/ht';
import {
  SUPPORTED_LOCALES,
  type SupportedLocale,
  type TranslationDictionary,
  type TranslationKey
} from './types';

export const LOCALE_STORAGE_KEY = 'sushi1010_locale';
export const LOCALE_COOKIE_NAME = 'sushi1010_locale';

const DICTIONARIES: Record<SupportedLocale, TranslationDictionary> = {
  es,
  en,
  pt,
  ht
};

const INTL_LOCALE_MAP: Record<SupportedLocale, string> = {
  es: 'es-CL',
  en: 'en-US',
  pt: 'pt-BR',
  ht: 'fr-HT'
};

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === 'string' && SUPPORTED_LOCALES.includes(value as SupportedLocale);
}

export function normalizeLocale(value: unknown, fallback: SupportedLocale = 'es'): SupportedLocale {
  if (isSupportedLocale(value)) {
    return value;
  }
  return fallback;
}

export function getDictionary(locale: SupportedLocale): TranslationDictionary {
  return DICTIONARIES[locale] ?? DICTIONARIES.es;
}

export function translate(
  dict: TranslationDictionary,
  key: TranslationKey,
  vars?: Record<string, string | number>
): string {
  const [section, field] = key.split('.') as [keyof TranslationDictionary, string];
  const sectionObj = dict[section] as Record<string, string> | undefined;
  let template = sectionObj?.[field] ?? key;

  if (vars) {
    for (const [varKey, varVal] of Object.entries(vars)) {
      template = template.replaceAll(`{{${varKey}}}`, () => String(varVal));
    }
  }

  return template;
}

export function formatCurrencyValue(amount: number, locale: SupportedLocale, currency = 'CLP'): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const intlLocale = INTL_LOCALE_MAP[locale] ?? 'es-CL';
  try {
    return new Intl.NumberFormat(intlLocale, {
      style: 'currency',
      currency,
      maximumFractionDigits: currency === 'CLP' ? 0 : 2
    }).format(safeAmount);
  } catch {
    return `$${Math.round(safeAmount).toLocaleString('es-CL')}`;
  }
}

export function formatDateValue(
  value: string | number | Date,
  locale: SupportedLocale,
  timeZone = 'America/Santiago',
  options?: Intl.DateTimeFormatOptions
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const intlLocale = INTL_LOCALE_MAP[locale] ?? 'es-CL';
  try {
    return new Intl.DateTimeFormat(intlLocale, {
      timeZone,
      dateStyle: 'medium',
      ...(options || {})
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export { SUPPORTED_LOCALES };
export type { SupportedLocale, TranslationDictionary, TranslationKey };
