'use client';

import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Image as ImageIcon,
  Loader2,
  Palette,
  RotateCcw,
  Save,
  Trash2,
  Type,
  Upload
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { ApiClientError } from '@/lib/api/client';
import { storeApi } from '@/lib/api/store';
import { getContrastRatio, normalizeHexColor, pickContrastForeground } from '@/lib/theme/brand-colors';

const DEFAULT_COLORS = {
  primary: '#DF171E',
  secondary: '#141414',
  accent: '#F59E0B'
};

const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

function isValidSafeMediaUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) {
    return true;
  }
  if (trimmed.length > 500 || /\s/.test(trimmed)) {
    return false;
  }
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function BrandingSettingsPanel() {
  const { tenant, branding, refreshBootstrap } = useBootstrap();
  const { showToast } = useToast();

  const logoUrlId = useId();
  const faviconUrlId = useId();
  const primaryId = useId();
  const secondaryId = useId();
  const accentId = useId();
  const fontId = useId();

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const faviconInputRef = useRef<HTMLInputElement | null>(null);

  const [logoUrl, setLogoUrl] = useState(branding.logoUrl ?? '');
  const [faviconUrl, setFaviconUrl] = useState(branding.faviconUrl ?? '');
  const [primaryColor, setPrimaryColor] = useState(
    normalizeHexColor(branding.colors?.primary, DEFAULT_COLORS.primary)
  );
  const [secondaryColor, setSecondaryColor] = useState(
    normalizeHexColor(branding.colors?.secondary, DEFAULT_COLORS.secondary)
  );
  const [accentColor, setAccentColor] = useState(
    normalizeHexColor(branding.colors?.accent, DEFAULT_COLORS.accent)
  );
  const [fontFamily, setFontFamily] = useState<'Inter' | 'Poppins'>(
    branding.fontFamily?.toLowerCase().includes('poppins') ? 'Poppins' : 'Inter'
  );

  const [logoPreviewError, setLogoPreviewError] = useState(false);
  const [faviconPreviewError, setFaviconPreviewError] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState<'logo' | 'favicon' | null>(null);
  const [storageUnavailableNote, setStorageUnavailableNote] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setLogoUrl(branding.logoUrl ?? '');
    setFaviconUrl(branding.faviconUrl ?? '');
    setPrimaryColor(normalizeHexColor(branding.colors?.primary, DEFAULT_COLORS.primary));
    setSecondaryColor(normalizeHexColor(branding.colors?.secondary, DEFAULT_COLORS.secondary));
    setAccentColor(normalizeHexColor(branding.colors?.accent, DEFAULT_COLORS.accent));
    setFontFamily(branding.fontFamily?.toLowerCase().includes('poppins') ? 'Poppins' : 'Inter');
    setLogoPreviewError(false);
    setFaviconPreviewError(false);
  }, [branding]);

  const handleFileUpload = async (assetType: 'logo' | 'favicon', event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    setFormError(null);
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      const msg = 'Formato no permitido. Solo se aceptan imágenes JPEG, PNG o WebP.';
      setFormError(msg);
      showToast(msg, 'error');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      const msg = 'El archivo supera el límite máximo de 5 MB.';
      setFormError(msg);
      showToast(msg, 'error');
      return;
    }

    setUploadingAsset(assetType);
    try {
      const res = await storeApi.uploadBrandingMedia(file, assetType);
      const uploadedUrl = res.media.url;
      if (assetType === 'logo') {
        setLogoUrl(uploadedUrl);
        setLogoPreviewError(false);
      } else {
        setFaviconUrl(uploadedUrl);
        setFaviconPreviewError(false);
      }
      setStorageUnavailableNote(null);
      await refreshBootstrap();
      showToast(
        res.message || `${assetType === 'logo' ? 'Logo' : 'Favicon'} subido y aplicado correctamente.`,
        'success'
      );
    } catch (err) {
      if (
        err instanceof ApiClientError &&
        (err.status === 503 || err.code === 'MEDIA_STORAGE_NOT_CONFIGURED')
      ) {
        const notice =
          'El almacenamiento multimedia en la nube no está configurado (HTTP 503). Puedes ingresar una URL HTTPS pública o ruta relativa (/assets/...) manualmente.';
        setStorageUnavailableNote(notice);
        showToast('Almacenamiento no configurado; usa el campo de URL manual.', 'warning');
      } else {
        const msg = err instanceof ApiClientError ? err.message : 'No se pudo subir la imagen.';
        setFormError(msg);
        showToast(msg, 'error');
      }
    } finally {
      setUploadingAsset(null);
    }
  };

  const handleResetPalette = () => {
    setPrimaryColor(DEFAULT_COLORS.primary);
    setSecondaryColor(DEFAULT_COLORS.secondary);
    setAccentColor(DEFAULT_COLORS.accent);
    setFontFamily('Inter');
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const trimmedLogo = logoUrl.trim();
    const trimmedFavicon = faviconUrl.trim();

    if (!isValidSafeMediaUrl(trimmedLogo)) {
      setFormError(
        'La URL del logo debe ser una ruta relativa (/assets/...) o una URL pública https:// válida.'
      );
      return;
    }
    if (!isValidSafeMediaUrl(trimmedFavicon)) {
      setFormError(
        'La URL del favicon debe ser una ruta relativa (/assets/...) o una URL pública https:// válida.'
      );
      return;
    }
    if (
      !HEX_COLOR_REGEX.test(primaryColor.trim()) ||
      !HEX_COLOR_REGEX.test(secondaryColor.trim()) ||
      !HEX_COLOR_REGEX.test(accentColor.trim())
    ) {
      setFormError('Todos los colores deben tener un código hexadecimal válido (#RGB o #RRGGBB).');
      return;
    }

    setIsSaving(true);
    try {
      const res = await storeApi.updateStoreSettings({
        logoUrl: trimmedLogo ? trimmedLogo : null,
        faviconUrl: trimmedFavicon ? trimmedFavicon : null,
        colorsJson: {
          primary: normalizeHexColor(primaryColor, DEFAULT_COLORS.primary),
          secondary: normalizeHexColor(secondaryColor, DEFAULT_COLORS.secondary),
          accent: normalizeHexColor(accentColor, DEFAULT_COLORS.accent)
        },
        fontFamily
      });
      await refreshBootstrap();
      showToast(res.message || 'Identidad visual actualizada correctamente.', 'success');
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'No se pudo guardar la configuración de marca.';
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const safePrimary = normalizeHexColor(primaryColor, DEFAULT_COLORS.primary);
  const safeSecondary = normalizeHexColor(secondaryColor, DEFAULT_COLORS.secondary);
  const safeAccent = normalizeHexColor(accentColor, DEFAULT_COLORS.accent);

  const primaryFg = pickContrastForeground(safePrimary);
  const secondaryFg = pickContrastForeground(safeSecondary);
  const accentFg = pickContrastForeground(safeAccent);

  const primaryBtnRatio = getContrastRatio(safePrimary, primaryFg);
  const primaryLightRatio = getContrastRatio(safePrimary, '#FFFFFF');
  const secondaryBtnRatio = getContrastRatio(safeSecondary, secondaryFg);
  const accentBtnRatio = getContrastRatio(safeAccent, accentFg);

  return (
    <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-color)] pb-4">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
            <Palette className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-lg font-bold text-[var(--text-main)]">Marca, Logotipo y Apariencia</h2>
            <p className="text-sm text-[var(--text-muted)]">
              Personaliza logotipo, favicon, paleta cromática y tipografía para{' '}
              <span className="font-semibold text-[var(--text-main)]">{tenant.name}</span>.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleResetPalette}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 text-xs font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>Restaurar colores por defecto</span>
        </button>
      </div>

      {storageUnavailableNote && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-warning)]/40 bg-[var(--color-warning-bg)] px-4 py-3 text-sm text-[var(--color-warning)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{storageUnavailableNote}</span>
        </div>
      )}

      {formError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6" noValidate>
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Logo Upload & URL */}
          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <label htmlFor={logoUrlId} className="text-sm font-semibold text-[var(--text-main)]">
                Logotipo Principal
              </label>
              <span className="text-xs text-[var(--text-muted)]">JPEG, PNG o WebP (máx. 5 MB)</span>
            </div>

            <div className="mb-3 flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)]">
                {logoUrl.trim() && !logoPreviewError ? (
                  <img
                    src={logoUrl.trim()}
                    alt="Vista previa de logotipo"
                    onError={() => setLogoPreviewError(true)}
                    className="h-full w-full object-contain p-1"
                  />
                ) : (
                  <ImageIcon className="h-6 w-6 text-[var(--text-muted)]" aria-hidden="true" />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => void handleFileUpload('logo', e)}
                />
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  disabled={uploadingAsset !== null || isSaving}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-60"
                >
                  {uploadingAsset === 'logo' ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>Subir Logo</span>
                </button>

                {logoUrl.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setLogoUrl('');
                      setLogoPreviewError(false);
                    }}
                    disabled={isSaving}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-3 text-xs font-semibold text-[var(--color-danger)] transition-colors hover:opacity-90 disabled:opacity-60"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Quitar</span>
                  </button>
                )}
              </div>
            </div>

            <input
              id={logoUrlId}
              type="text"
              value={logoUrl}
              onChange={(e) => {
                setLogoUrl(e.target.value);
                setLogoPreviewError(false);
              }}
              placeholder="https://... o /assets/logo.png"
              disabled={isSaving}
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)]"
            />
          </div>

          {/* Favicon Upload & URL */}
          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <label htmlFor={faviconUrlId} className="text-sm font-semibold text-[var(--text-main)]">
                Favicon (Ícono de pestaña)
              </label>
              <span className="text-xs text-[var(--text-muted)]">Cuadrado 1:1 (máx. 5 MB)</span>
            </div>

            <div className="mb-3 flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)]">
                {faviconUrl.trim() && !faviconPreviewError ? (
                  <img
                    src={faviconUrl.trim()}
                    alt="Vista previa de favicon"
                    onError={() => setFaviconPreviewError(true)}
                    className="h-10 w-10 object-contain"
                  />
                ) : (
                  <ImageIcon className="h-6 w-6 text-[var(--text-muted)]" aria-hidden="true" />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={faviconInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => void handleFileUpload('favicon', e)}
                />
                <button
                  type="button"
                  onClick={() => faviconInputRef.current?.click()}
                  disabled={uploadingAsset !== null || isSaving}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-60"
                >
                  {uploadingAsset === 'favicon' ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>Subir Favicon</span>
                </button>

                {faviconUrl.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setFaviconUrl('');
                      setFaviconPreviewError(false);
                    }}
                    disabled={isSaving}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-3 text-xs font-semibold text-[var(--color-danger)] transition-colors hover:opacity-90 disabled:opacity-60"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Quitar</span>
                  </button>
                )}
              </div>
            </div>

            <input
              id={faviconUrlId}
              type="text"
              value={faviconUrl}
              onChange={(e) => {
                setFaviconUrl(e.target.value);
                setFaviconPreviewError(false);
              }}
              placeholder="https://... o /assets/favicon.png"
              disabled={isSaving}
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)]"
            />
          </div>
        </div>

        {/* Palette & Font */}
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
            <label htmlFor={primaryId} className="mb-2 block text-xs font-semibold text-[var(--text-main)]">
              Color Primario (CTA y Marca)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Selector visual color primario"
                value={safePrimary}
                onChange={(e) => setPrimaryColor(e.target.value.toUpperCase())}
                className="h-11 w-12 shrink-0 cursor-pointer rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-1"
              />
              <input
                id={primaryId}
                type="text"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                placeholder="#DF171E"
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 font-mono text-sm text-[var(--text-main)]"
              />
            </div>
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
            <label htmlFor={secondaryId} className="mb-2 block text-xs font-semibold text-[var(--text-main)]">
              Color Secundario (Confirmación)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Selector visual color secundario"
                value={safeSecondary}
                onChange={(e) => setSecondaryColor(e.target.value.toUpperCase())}
                className="h-11 w-12 shrink-0 cursor-pointer rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-1"
              />
              <input
                id={secondaryId}
                type="text"
                value={secondaryColor}
                onChange={(e) => setSecondaryColor(e.target.value)}
                placeholder="#141414"
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 font-mono text-sm text-[var(--text-main)]"
              />
            </div>
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
            <label htmlFor={accentId} className="mb-2 block text-xs font-semibold text-[var(--text-main)]">
              Color de Acento (Destacados)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Selector visual color acento"
                value={safeAccent}
                onChange={(e) => setAccentColor(e.target.value.toUpperCase())}
                className="h-11 w-12 shrink-0 cursor-pointer rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-1"
              />
              <input
                id={accentId}
                type="text"
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                placeholder="#F59E0B"
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 font-mono text-sm text-[var(--text-main)]"
              />
            </div>
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
            <label
              htmlFor={fontId}
              className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-main)]"
            >
              <Type className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
              <span>Tipografía Principal</span>
            </label>
            <select
              id={fontId}
              value={fontFamily}
              onChange={(e) => setFontFamily(e.target.value === 'Poppins' ? 'Poppins' : 'Inter')}
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
            >
              <option value="Inter">Inter (Limpia y compacta)</option>
              <option value="Poppins">Poppins (Moderna y expresiva)</option>
            </select>
          </div>
        </div>

        {/* Live Swatch & WCAG Contrast Preview */}
        <div
          className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4"
          style={{
            fontFamily:
              fontFamily === 'Poppins'
                ? 'var(--font-poppins), var(--font-inter), system-ui, sans-serif'
                : 'var(--font-inter), system-ui, sans-serif'
          }}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Vista previa en vivo y contraste WCAG 2.1
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-main)]">
              Fuente activa: {fontFamily}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center gap-3">
              {logoUrl.trim() && !logoPreviewError ? (
                <img
                  src={logoUrl.trim()}
                  alt="Preview navbar logo"
                  className="h-10 w-10 rounded-[var(--radius-sm)] object-contain"
                />
              ) : (
                <div
                  className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-sm)] text-sm font-bold"
                  style={{ backgroundColor: safePrimary, color: primaryFg }}
                >
                  {tenant.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <p className="text-sm font-bold text-[var(--text-main)]">{tenant.name}</p>
                <p className="text-xs text-[var(--text-muted)]">Ejemplo de encabezado de tienda</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 sm:ml-auto">
              <span
                className="inline-flex min-h-[38px] items-center rounded-[var(--radius-sm)] px-3.5 text-xs font-bold shadow-xs"
                style={{ backgroundColor: safePrimary, color: primaryFg }}
              >
                Primario ({primaryBtnRatio.toFixed(1)}:1)
              </span>
              <span
                className="inline-flex min-h-[38px] items-center rounded-[var(--radius-sm)] px-3.5 text-xs font-bold shadow-xs"
                style={{ backgroundColor: safeSecondary, color: secondaryFg }}
              >
                Secundario ({secondaryBtnRatio.toFixed(1)}:1)
              </span>
              <span
                className="inline-flex min-h-[38px] items-center rounded-[var(--radius-sm)] px-3.5 text-xs font-bold shadow-xs"
                style={{ backgroundColor: safeAccent, color: accentFg }}
              >
                Acento ({accentBtnRatio.toFixed(1)}:1)
              </span>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1 rounded-[var(--radius-full)] px-2.5 py-1 font-medium ${
                primaryBtnRatio >= 4.5
                  ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                  : 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Botón primario: {primaryBtnRatio.toFixed(2)}:1 ({primaryBtnRatio >= 4.5 ? 'AA OK' : 'Ajustado'})
            </span>
            <span className="inline-flex items-center gap-1 rounded-[var(--radius-full)] bg-[var(--bg-surface)] px-2.5 py-1 text-[var(--text-muted)]">
              Primario sobre blanco: {primaryLightRatio.toFixed(2)}:1 (el tema deriva texto accesible
              automático)
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-[var(--border-color)] pt-4">
          <button
            type="submit"
            disabled={isSaving || uploadingAsset !== null}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Guardar Marca y Apariencia</span>
          </button>
        </div>
      </form>
    </section>
  );
}
