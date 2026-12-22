export type ThemeMode = 'light' | 'dark';

const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const LIGHT_WORST_SURFACE = '#E6ECEA';
const DARK_WORST_SURFACE = '#22262A';

const DEFAULT_BRAND_PALETTE = {
  light: {
    primary: '#DF171E',
    secondary: '#141414',
    accent: '#F59E0B'
  },
  dark: {
    primary: '#DF171E',
    secondary: '#141414',
    accent: '#F59E0B'
  }
} as const;

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

interface HslColor {
  h: number;
  s: number;
  l: number;
}

export function normalizeHexColor(input: unknown, fallback: string): string {
  if (typeof input !== 'string') {
    return fallback;
  }
  const trimmed = input.trim();
  if (!HEX_COLOR_PATTERN.test(trimmed)) {
    return fallback;
  }
  if (trimmed.length === 4) {
    const r = trimmed[1] ?? '0';
    const g = trimmed[2] ?? '0';
    const b = trimmed[3] ?? '0';
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  if (trimmed.length === 9) {
    return trimmed.slice(0, 7).toUpperCase();
  }
  return trimmed.toUpperCase();
}

function hexToRgb(hex: string): RgbColor {
  const clean = normalizeHexColor(hex, '#111514').slice(1);
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return { r, g, b };
}

function rgbToHex({ r, g, b }: RgbColor): string {
  const clamp = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
  const toHex = (value: number) => clamp(value).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const channel = (value: number) => {
    const srgb = value / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function pickContrastForeground(bgHex: string): '#FFFFFF' | '#111514' | '#000000' {
  const safeBg = normalizeHexColor(bgHex, '#111514');
  const whiteRatio = getContrastRatio(safeBg, '#FFFFFF');
  const darkRatio = getContrastRatio(safeBg, '#111514');

  if (whiteRatio >= 4.5 || darkRatio >= 4.5) {
    return whiteRatio >= darkRatio ? '#FFFFFF' : '#111514';
  }

  const blackRatio = getContrastRatio(safeBg, '#000000');
  return blackRatio >= whiteRatio ? '#000000' : '#FFFFFF';
}

function rgbToHsl({ r, g, b }: RgbColor): HslColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return { h: 0, s: 0, l: l * 100 };
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

  let h = 0;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }

  return { h: (h / 6) * 360, s: s * 100, l: l * 100 };
}

function hslToRgb({ h, s, l }: HslColor): RgbColor {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;

  if (sn === 0) {
    const v = ln * 255;
    return { r: v, g: v, b: v };
  }

  const hue2rgb = (p: number, q: number, t: number): number => {
    let tn = t;
    if (tn < 0) tn += 1;
    if (tn > 1) tn -= 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };

  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;

  return {
    r: hue2rgb(p, q, hn + 1 / 3) * 255,
    g: hue2rgb(p, q, hn) * 255,
    b: hue2rgb(p, q, hn - 1 / 3) * 255
  };
}

export function deriveAccessibleTextColor(brandHex: string, worstSurfaceHex: string, minRatio = 4.5): string {
  const safeBrand = normalizeHexColor(brandHex, '#DF171E');
  const safeSurface = normalizeHexColor(worstSurfaceHex, LIGHT_WORST_SURFACE);

  if (getContrastRatio(safeBrand, safeSurface) >= minRatio) {
    return safeBrand;
  }

  const surfaceIsDark = relativeLuminance(safeSurface) < 0.25;
  const hsl = rgbToHsl(hexToRgb(safeBrand));
  const step = surfaceIsDark ? 2 : -2;

  let candidate = safeBrand;
  let currentL = hsl.l;

  for (let i = 0; i < 50; i += 1) {
    currentL = Math.max(4, Math.min(96, currentL + step));
    candidate = rgbToHex(hslToRgb({ h: hsl.h, s: hsl.s, l: currentL }));
    if (getContrastRatio(candidate, safeSurface) >= minRatio) {
      return candidate;
    }
    if ((surfaceIsDark && currentL >= 96) || (!surfaceIsDark && currentL <= 4)) {
      break;
    }
  }

  return surfaceIsDark ? '#FFFFFF' : '#111514';
}

export function deriveHoverColor(baseHex: string, fgHex: '#FFFFFF' | '#111514' | '#000000'): string {
  const safeBase = normalizeHexColor(baseHex, '#DF171E');
  const hsl = rgbToHsl(hexToRgb(safeBase));
  const targetL = fgHex === '#FFFFFF' ? Math.max(6, hsl.l - 10) : Math.min(94, hsl.l + 10);
  return rgbToHex(hslToRgb({ h: hsl.h, s: hsl.s, l: targetL }));
}

export function resolveTenantFontFamily(fontFamily: string | null | undefined): string {
  const normalized = (fontFamily || '').trim().toLowerCase();
  if (normalized.includes('poppins')) {
    return 'var(--font-poppins), var(--font-inter), system-ui, sans-serif';
  }
  return 'var(--font-inter), system-ui, -apple-system, sans-serif';
}

export function buildTenantThemeVars(
  colors: Record<string, string> | null | undefined,
  theme: ThemeMode,
  fontFamily?: string | null
): Record<string, string> {
  const defaults = DEFAULT_BRAND_PALETTE[theme];
  const worstSurface = theme === 'dark' ? DARK_WORST_SURFACE : LIGHT_WORST_SURFACE;

  const primary = normalizeHexColor(colors?.primary, defaults.primary);
  const secondary = normalizeHexColor(colors?.secondary, defaults.secondary);
  const accent = normalizeHexColor(colors?.accent, defaults.accent);

  const primaryForeground = pickContrastForeground(primary);
  const secondaryForeground = pickContrastForeground(secondary);
  const accentForeground = pickContrastForeground(accent);

  const primaryText = deriveAccessibleTextColor(primary, worstSurface, 4.5);
  const secondaryText = deriveAccessibleTextColor(secondary, worstSurface, 4.5);
  const accentText = deriveAccessibleTextColor(accent, worstSurface, 4.5);

  const primaryHover = deriveHoverColor(primary, primaryForeground);
  const secondaryHover = deriveHoverColor(secondary, secondaryForeground);
  const primaryRgb = hexToRgb(primary);
  const primaryShadowAlpha = theme === 'dark' ? 0.32 : 0.24;

  return {
    '--color-primary': primary,
    '--brand-primary': primary,
    '--color-accent-red': primary,
    '--color-primary-hover': primaryHover,
    '--color-primary-foreground': primaryForeground,
    '--color-primary-text': primaryText,
    '--text-red': primaryText,
    '--shadow-primary': `0 6px 20px rgba(${primaryRgb.r}, ${primaryRgb.g}, ${primaryRgb.b}, ${primaryShadowAlpha})`,

    '--color-secondary': secondary,
    '--brand-secondary': secondary,
    '--color-secondary-hover': secondaryHover,
    '--color-secondary-light': secondaryText,
    '--color-secondary-foreground': secondaryForeground,
    '--color-secondary-text': secondaryText,

    '--color-accent': accent,
    '--color-accent-foreground': accentForeground,
    '--color-accent-text': accentText,

    '--font-body': resolveTenantFontFamily(fontFamily),
    '--font-heading': 'var(--font-poppins), var(--font-inter), system-ui, sans-serif'
  };
}
