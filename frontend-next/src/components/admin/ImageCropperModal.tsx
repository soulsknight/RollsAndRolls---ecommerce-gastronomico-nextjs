'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent
} from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Image as ImageIcon,
  Loader2,
  Move,
  RotateCcw,
  Upload,
  X,
  ZoomIn
} from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { catalogApi } from '@/lib/api/catalog';
import { ApiClientError } from '@/lib/api/client';
import type { UploadedMediaPayload } from '@/types/api';

export interface ImageCropperModalProps {
  isOpen: boolean;
  initialImageUrl?: string;
  productId?: string | null;
  onClose: () => void;
  onUploaded: (url: string, meta?: UploadedMediaPayload) => void;
}

interface OutputPreset {
  id: '800x500' | '960x600' | '640x640';
  label: string;
  width: number;
  height: number;
}

const DEFAULT_OUTPUT_PRESET: OutputPreset = {
  id: '800x500',
  label: '800 x 500 px (Carta / Promo 16:10)',
  width: 800,
  height: 500
};

const OUTPUT_PRESETS: OutputPreset[] = [
  DEFAULT_OUTPUT_PRESET,
  { id: '960x600', label: '960 x 600 px (Hero Destacado)', width: 960, height: 600 },
  { id: '640x640', label: '640 x 640 px (Cuadrada 1:1)', width: 640, height: 640 }
];

const ALLOWED_DECLARED_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/octet-stream'
]);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const PREVIEW_STAGE_WIDTH = 640;

function detectImageMagicBytes(
  header: Uint8Array
): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  // JPEG: FF D8 FF [C0..FE]
  const jpegMarker = header[3];
  if (
    header.length >= 4 &&
    header[0] === 0xff &&
    header[1] === 0xd8 &&
    header[2] === 0xff &&
    jpegMarker !== undefined &&
    jpegMarker >= 0xc0 &&
    jpegMarker <= 0xfe
  ) {
    return 'image/jpeg';
  }

  // PNG: 8-byte signature + IHDR chunk header
  if (
    header.length >= 16 &&
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47 &&
    header[4] === 0x0d &&
    header[5] === 0x0a &&
    header[6] === 0x1a &&
    header[7] === 0x0a &&
    header[12] === 0x49 &&
    header[13] === 0x48 &&
    header[14] === 0x44 &&
    header[15] === 0x52
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    header.length >= 12 &&
    header[0] === 0x52 &&
    header[1] === 0x49 &&
    header[2] === 0x46 &&
    header[3] === 0x46 &&
    header[8] === 0x57 &&
    header[9] === 0x45 &&
    header[10] === 0x42 &&
    header[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

function drawCroppedImage(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  targetW: number,
  targetH: number,
  zoomPct: number,
  offsetXPct: number,
  offsetYPct: number
) {
  ctx.clearRect(0, 0, targetW, targetH);
  ctx.fillStyle = '#111514';
  ctx.fillRect(0, 0, targetW, targetH);

  const naturalW = image.naturalWidth || image.width;
  const naturalH = image.naturalHeight || image.height;
  if (!naturalW || !naturalH) {
    return;
  }

  const baseScale = Math.max(targetW / naturalW, targetH / naturalH);
  const scale = baseScale * (zoomPct / 100);
  const drawW = naturalW * scale;
  const drawH = naturalH * scale;

  const extraX = Math.max(0, (drawW - targetW) / 2);
  const extraY = Math.max(0, (drawH - targetH) / 2);
  const dx = (targetW - drawW) / 2 + (offsetXPct / 100) * extraX;
  const dy = (targetH - drawH) / 2 + (offsetYPct / 100) * extraY;

  ctx.drawImage(image, dx, dy, drawW, drawH);
}

export function ImageCropperModal({
  isOpen,
  initialImageUrl,
  productId,
  onClose,
  onUploaded
}: ImageCropperModalProps) {
  const { showToast } = useToast();
  const { t } = useI18n();

  const titleId = useId();
  const fileInputId = useId();
  const presetSelectId = useId();
  const zoomId = useId();
  const offsetXId = useId();
  const offsetYId = useId();

  const [presetId, setPresetId] = useState<OutputPreset['id']>('800x500');
  const [zoomPct, setZoomPct] = useState(100);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [hasLoadedImage, setHasLoadedImage] = useState(false);
  const [imageLoadError, setImageLoadError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [storageUnconfigured, setStorageUnconfigured] = useState(false);
  const [fallbackDownloadUrl, setFallbackDownloadUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [imageVersion, setImageVersion] = useState(0);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const previewObjectUrlRef = useRef<string | null>(null);
  const fallbackDownloadUrlRef = useRef<string | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const fileSelectionSeqRef = useRef(0);
  const imageLoadSeqRef = useRef(0);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    originOffsetX: number;
    originOffsetY: number;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    originOffsetX: 0,
    originOffsetY: 0
  });

  const activePreset = useMemo<OutputPreset>(
    () => OUTPUT_PRESETS.find((item) => item.id === presetId) ?? DEFAULT_OUTPUT_PRESET,
    [presetId]
  );

  const stageHeight = useMemo(
    () => Math.round((PREVIEW_STAGE_WIDTH * activePreset.height) / activePreset.width),
    [activePreset]
  );

  const revokePreviewObjectUrl = useCallback(() => {
    if (previewObjectUrlRef.current) {
      URL.revokeObjectURL(previewObjectUrlRef.current);
      previewObjectUrlRef.current = null;
    }
  }, []);

  const revokeFallbackDownloadUrl = useCallback(() => {
    if (fallbackDownloadUrlRef.current) {
      URL.revokeObjectURL(fallbackDownloadUrlRef.current);
      fallbackDownloadUrlRef.current = null;
    }
    setFallbackDownloadUrl(null);
  }, []);

  const redrawStage = useCallback(() => {
    const canvas = stageCanvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    const img = loadedImageRef.current;
    if (!img || !hasLoadedImage) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#111514';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return;
    }
    drawCroppedImage(ctx, img, canvas.width, canvas.height, zoomPct, offsetX, offsetY);
  }, [hasLoadedImage, zoomPct, offsetX, offsetY]);

  useEffect(() => {
    if (imageVersion >= 0) {
      redrawStage();
    }
  }, [redrawStage, stageHeight, imageVersion]);

  const loadImageSource = useCallback(
    (src: string, useAnonymousCors: boolean) => {
      const loadSeq = ++imageLoadSeqRef.current;
      setImageLoadError(null);
      setUploadError(null);
      setStorageUnconfigured(false);
      revokeFallbackDownloadUrl();

      const img = new Image();
      if (useAnonymousCors && /^https?:\/\//i.test(src)) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        if (loadSeq !== imageLoadSeqRef.current || !isOpenRef.current) {
          return;
        }
        loadedImageRef.current = img;
        setHasLoadedImage(true);
        setZoomPct(100);
        setOffsetX(0);
        setOffsetY(0);
        setImageVersion((v) => v + 1);
      };
      img.onerror = () => {
        if (loadSeq !== imageLoadSeqRef.current || !isOpenRef.current) {
          return;
        }
        if (useAnonymousCors && /^https?:\/\//i.test(src)) {
          loadImageSource(src, false);
          return;
        }
        loadedImageRef.current = null;
        setHasLoadedImage(false);
        setImageVersion((v) => v + 1);
        setImageLoadError(
          'No se pudo cargar la vista previa de la imagen actual. Selecciona un archivo JPEG, PNG o WebP desde tu equipo.'
        );
      };
      img.src = src;
    },
    [revokeFallbackDownloadUrl]
  );

  const handleClose = useCallback(() => {
    if (isUploading) {
      return;
    }
    fileSelectionSeqRef.current += 1;
    imageLoadSeqRef.current += 1;
    revokePreviewObjectUrl();
    revokeFallbackDownloadUrl();
    onClose();
  }, [isUploading, revokePreviewObjectUrl, revokeFallbackDownloadUrl, onClose]);

  useEffect(() => {
    return () => {
      revokePreviewObjectUrl();
      revokeFallbackDownloadUrl();
    };
  }, [revokePreviewObjectUrl, revokeFallbackDownloadUrl]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => {
      fileInputRef.current?.focus();
    }, 20);

    return () => {
      window.clearTimeout(focusTimer);
      lastFocusedRef.current?.focus?.();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      fileSelectionSeqRef.current += 1;
      imageLoadSeqRef.current += 1;
      revokePreviewObjectUrl();
      revokeFallbackDownloadUrl();
      loadedImageRef.current = null;
      setHasLoadedImage(false);
      setImageLoadError(null);
      setUploadError(null);
      setStorageUnconfigured(false);
      return;
    }

    setUploadError(null);
    setStorageUnconfigured(false);
    setZoomPct(100);
    setOffsetX(0);
    setOffsetY(0);

    if (initialImageUrl && initialImageUrl.trim()) {
      loadImageSource(initialImageUrl.trim(), true);
    } else {
      imageLoadSeqRef.current += 1;
      loadedImageRef.current = null;
      setHasLoadedImage(false);
      setImageLoadError(null);
    }
  }, [
    isOpen,
    initialImageUrl,
    loadImageSource,
    revokePreviewObjectUrl,
    revokeFallbackDownloadUrl
  ]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isUploading) {
        event.preventDefault();
        handleClose();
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
  }, [isOpen, isUploading, handleClose]);

  if (!isOpen) {
    return null;
  }

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    const selectionSeq = ++fileSelectionSeqRef.current;

    setUploadError(null);
    setImageLoadError(null);

    const declaredMime = file.type.trim().toLowerCase();
    if (declaredMime && !ALLOWED_DECLARED_MIMES.has(declaredMime)) {
      const msg =
        'Formato no permitido. Solo se aceptan imágenes JPEG, PNG o WebP (no GIF ni SVG).';
      setUploadError(msg);
      showToast(msg, 'error');
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      const msg = 'La imagen supera el límite de 5 MB. Reduce su tamaño antes de subir.';
      setUploadError(msg);
      showToast(msg, 'error');
      return;
    }

    let header: Uint8Array;
    try {
      header = new Uint8Array(await file.slice(0, 24).arrayBuffer());
    } catch {
      if (selectionSeq !== fileSelectionSeqRef.current || !isOpenRef.current) {
        return;
      }
      const msg = 'No se pudo leer el encabezado binario del archivo seleccionado.';
      setUploadError(msg);
      showToast(msg, 'error');
      return;
    }

    if (selectionSeq !== fileSelectionSeqRef.current || !isOpenRef.current) {
      return;
    }

    const detectedMime = detectImageMagicBytes(header);
    if (!detectedMime) {
      const msg =
        'El archivo no corresponde a una imagen JPEG, PNG o WebP válida (firma binaria inválida).';
      setUploadError(msg);
      showToast(msg, 'error');
      return;
    }

    revokePreviewObjectUrl();
    const objectUrl = URL.createObjectURL(file);
    previewObjectUrlRef.current = objectUrl;
    loadImageSource(objectUrl, false);
  };

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!hasLoadedImage || isUploading) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originOffsetX: offsetX,
      originOffsetY: offsetY
    };
    setIsDragging(true);
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!dragStateRef.current.active) {
      return;
    }
    const dx = event.clientX - dragStateRef.current.startX;
    const dy = event.clientY - dragStateRef.current.startY;
    const nextX = Math.max(-100, Math.min(100, Math.round(dragStateRef.current.originOffsetX + dx * 0.45)));
    const nextY = Math.max(-100, Math.min(100, Math.round(dragStateRef.current.originOffsetY + dy * 0.45)));
    setOffsetX(nextX);
    setOffsetY(nextY);
  };

  const handlePointerEnd = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!dragStateRef.current.active) {
      return;
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragStateRef.current.active = false;
    dragStateRef.current.pointerId = null;
    setIsDragging(false);
  };

  const handleResetCrop = () => {
    setZoomPct(100);
    setOffsetX(0);
    setOffsetY(0);
  };

  const handleUpload = async () => {
    if (!loadedImageRef.current || !hasLoadedImage) {
      setUploadError('Primero selecciona una imagen JPEG, PNG o WebP válida.');
      return;
    }

    setUploadError(null);
    setStorageUnconfigured(false);
    revokeFallbackDownloadUrl();

    const offscreen = document.createElement('canvas');
    offscreen.width = activePreset.width;
    offscreen.height = activePreset.height;
    const ctx = offscreen.getContext('2d');
    if (!ctx) {
      setUploadError('El navegador no pudo inicializar el lienzo de recorte.');
      return;
    }

    drawCroppedImage(
      ctx,
      loadedImageRef.current,
      activePreset.width,
      activePreset.height,
      zoomPct,
      offsetX,
      offsetY
    );

    let blob: Blob | null = null;
    try {
      blob = await new Promise<Blob | null>((resolve, reject) => {
        try {
          offscreen.toBlob((result) => resolve(result), 'image/jpeg', 0.86);
        } catch (err) {
          reject(err);
        }
      });
    } catch (err) {
      const isSecurity =
        err instanceof DOMException && err.name === 'SecurityError';
      setUploadError(
        isSecurity
          ? 'La imagen remota bloquea la exportación por CORS. Selecciona un archivo local (.jpg, .png o .webp) desde tu equipo para recortar y subir.'
          : 'No se pudo exportar el recorte de la imagen.'
      );
      return;
    }

    if (!blob) {
      setUploadError('No se pudo generar el archivo recortado.');
      return;
    }

    if (blob.size > MAX_UPLOAD_BYTES) {
      setUploadError('El recorte generado supera 5 MB. Elige un preset menor.');
      return;
    }

    const file = new File([blob], 'producto.jpg', { type: 'image/jpeg' });

    setIsUploading(true);
    try {
      const res = await catalogApi.uploadProductMedia(file, productId || undefined);
      showToast('Imagen recortada y subida correctamente.', 'success');
      revokePreviewObjectUrl();
      revokeFallbackDownloadUrl();
      onUploaded(res.media.url, res.media);
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 503 || err.code === 'MEDIA_STORAGE_NOT_CONFIGURED') {
          const downloadUrl = URL.createObjectURL(blob);
          fallbackDownloadUrlRef.current = downloadUrl;
          setFallbackDownloadUrl(downloadUrl);
          setStorageUnconfigured(true);
          setUploadError(
            'El almacenamiento de medios no está configurado en el servidor (503). Descarga el recorte (.jpg) e ingresa una ruta /assets/... o URL https://... en el editor.'
          );
          return;
        }
        setUploadError(err.message);
      } else {
        setUploadError(t('common.errorGeneric'));
      }
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isUploading) {
          handleClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
              <ImageIcon className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id={titleId} className="text-base font-bold text-[var(--text-main)]">
                Recortar y Subir Imagen de Producto
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Acepta JPEG, PNG o WebP hasta 5 MB. Arrastra el encuadre o ajusta el zoom.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            disabled={isUploading}
            aria-label={t('common.close')}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)] disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5">
          {uploadError && (
            <div
              role="alert"
              className="flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{uploadError}</span>
              </div>
              {storageUnconfigured && fallbackDownloadUrl && (
                <div>
                  <a
                    href={fallbackDownloadUrl}
                    download="producto.jpg"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/40 bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>Descargar recorte (.jpg)</span>
                  </a>
                </div>
              )}
            </div>
          )}

          {imageLoadError && !uploadError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-warning)]/35 bg-[var(--color-warning-bg)] px-4 py-3 text-sm text-[var(--color-warning)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{imageLoadError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <label
                htmlFor={fileInputId}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)]"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>Seleccionar archivo</span>
              </label>
              <input
                ref={fileInputRef}
                id={fileInputId}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => void handleFileChange(event)}
                disabled={isUploading}
                className="sr-only"
              />
            </div>

            <div className="w-full sm:w-72">
              <label
                htmlFor={presetSelectId}
                className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
              >
                Formato de salida
              </label>
              <select
                id={presetSelectId}
                value={presetId}
                onChange={(e) => setPresetId(e.target.value as OutputPreset['id'])}
                disabled={isUploading}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
              >
                {OUTPUT_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-[640px] overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[#111514]">
            <canvas
              ref={stageCanvasRef}
              width={PREVIEW_STAGE_WIDTH}
              height={stageHeight}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              className={`block w-full touch-none select-none ${
                hasLoadedImage
                  ? isDragging
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
                  : 'cursor-default'
              }`}
              aria-label="Lienzo interactivo de recorte de producto"
            />

            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3"
            >
              <div className="border-r border-b border-white/20" />
              <div className="border-r border-b border-white/20" />
              <div className="border-b border-white/20" />
              <div className="border-r border-b border-white/20" />
              <div className="border-r border-b border-white/20" />
              <div className="border-b border-white/20" />
              <div className="border-r border-white/20" />
              <div className="border-r border-white/20" />
              <div />
            </div>

            {!hasLoadedImage && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-white/80">
                <ImageIcon className="h-8 w-8" aria-hidden="true" />
                <p className="text-sm font-medium">
                  Selecciona una imagen JPEG, PNG o WebP para comenzar el recorte
                </p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5 sm:grid-cols-3">
            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[var(--text-main)]">
                <label htmlFor={zoomId} className="inline-flex items-center gap-1">
                  <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Zoom</span>
                </label>
                <span>{zoomPct}%</span>
              </div>
              <input
                id={zoomId}
                type="range"
                min={100}
                max={260}
                step={5}
                value={zoomPct}
                onChange={(e) => setZoomPct(Number(e.target.value))}
                disabled={!hasLoadedImage || isUploading}
                className="h-2 w-full cursor-pointer accent-[var(--color-primary)]"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[var(--text-main)]">
                <label htmlFor={offsetXId} className="inline-flex items-center gap-1">
                  <Move className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Encuadre X</span>
                </label>
                <span>{offsetX}</span>
              </div>
              <input
                id={offsetXId}
                type="range"
                min={-100}
                max={100}
                step={2}
                value={offsetX}
                onChange={(e) => setOffsetX(Number(e.target.value))}
                disabled={!hasLoadedImage || isUploading}
                className="h-2 w-full cursor-pointer accent-[var(--color-primary)]"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[var(--text-main)]">
                <label htmlFor={offsetYId} className="inline-flex items-center gap-1">
                  <Move className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Encuadre Y</span>
                </label>
                <span>{offsetY}</span>
              </div>
              <input
                id={offsetYId}
                type="range"
                min={-100}
                max={100}
                step={2}
                value={offsetY}
                onChange={(e) => setOffsetY(Number(e.target.value))}
                disabled={!hasLoadedImage || isUploading}
                className="h-2 w-full cursor-pointer accent-[var(--color-primary)]"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border-color)] px-5 py-4">
          <button
            type="button"
            onClick={handleResetCrop}
            disabled={!hasLoadedImage || isUploading}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Restablecer</span>
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleClose}
              disabled={isUploading}
              className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={() => void handleUpload()}
              disabled={!hasLoadedImage || isUploading}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isUploading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Subir Imagen</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
