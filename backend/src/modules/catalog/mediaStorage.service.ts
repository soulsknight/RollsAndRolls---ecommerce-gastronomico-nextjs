import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import express from 'express';
import { AppError } from '../../shared/errors/AppError';
import { assertSafeRemoteEndpointUrl } from '../../shared/security/mediaUrl';
import type { UploadedMediaPayload } from '../../shared/types';

export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';
export type MediaStorageProviderName = 'supabase' | 'r2';
export type MediaFolder = 'products' | 'branding';

export interface DetectedImageType {
  mimeType: AllowedImageMime;
  extension: 'jpg' | 'png' | 'webp';
}

export interface StoragePutObjectParams {
  objectKey: string;
  buffer: Buffer;
  mimeType: AllowedImageMime;
}

export interface StoragePutObjectResult {
  url: string;
  objectKey: string;
  provider: MediaStorageProviderName;
}

export interface MediaStorageAdapter {
  readonly provider: MediaStorageProviderName;
  putObject(params: StoragePutObjectParams): Promise<StoragePutObjectResult>;
}

export interface ParsedUploadedMedia {
  buffer: Buffer;
  declaredMimeType: string | null;
  originalFilename: string | null;
  folder: MediaFolder;
  productId: string | null;
  assetType: 'logo' | 'favicon' | null;
}

const DEFAULT_MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const HARD_MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const MULTIPART_OVERHEAD_BYTES = 256 * 1024;
const TENANT_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const SAFE_BUCKET_RE = /^[a-zA-Z0-9._-]{1,64}$/;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const ALLOWED_DECLARED_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/octet-stream'
]);

const FORBIDDEN_URL_FIELDS = new Set([
  'url',
  'imageurl',
  'sourceurl',
  'remoteurl',
  'fetchurl',
  'fileurl',
  'logourl',
  'faviconurl'
]);

let customAdapterForTests: MediaStorageAdapter | null = null;

export function setMediaStorageAdapterForTests(adapter: MediaStorageAdapter | null): void {
  customAdapterForTests = adapter;
}

export function getMaxMediaUploadBytes(): number {
  const raw = process.env.MEDIA_UPLOAD_MAX_BYTES;
  if (!raw) return DEFAULT_MAX_UPLOAD_BYTES;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_MAX_UPLOAD_BYTES;
  return Math.min(Math.round(parsed), HARD_MAX_UPLOAD_BYTES);
}

/**
 * Inspecciona los magic bytes reales del binario (sin confiar en la extensión ni en Content-Type).
 */
export function detectImageMimeFromBuffer(buffer: Buffer): DetectedImageType | null {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return null;
  }

  // JPEG: FF D8 FF [C0..FE]
  if (
    buffer.length >= 4 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff &&
    buffer[3] >= 0xc0 &&
    buffer[3] <= 0xfe
  ) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }

  // PNG: 8-byte signature + IHDR chunk header
  if (
    buffer.length >= 24 &&
    buffer.subarray(0, 8).equals(PNG_SIGNATURE) &&
    buffer.subarray(12, 16).toString('ascii') === 'IHDR'
  ) {
    return { mimeType: 'image/png', extension: 'png' };
  }

  // WebP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', extension: 'webp' };
  }

  return null;
}

export function buildTenantMediaObjectKey(
  tenantId: string,
  folder: MediaFolder,
  extension: 'jpg' | 'png' | 'webp'
): string {
  const cleanTenant = String(tenantId || '').trim();
  if (!TENANT_ID_RE.test(cleanTenant)) {
    throw AppError.badRequest('Identificador de tenant inválido para almacenamiento.', 'INVALID_TENANT_ID');
  }
  const safeFolder: MediaFolder = folder === 'branding' ? 'branding' : 'products';
  return `tenants/${cleanTenant}/${safeFolder}/${crypto.randomUUID()}.${extension}`;
}

function encodeObjectKeySegments(objectKey: string): string {
  return objectKey
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

export class SupabaseStorageAdapter implements MediaStorageAdapter {
  public readonly provider = 'supabase' as const;

  public async putObject(params: StoragePutObjectParams): Promise<StoragePutObjectResult> {
    const rawUrl = String(process.env.SUPABASE_URL || '').trim();
    const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const bucket = String(process.env.SUPABASE_STORAGE_BUCKET || 'catalog-media').trim();
    const rawCdnUrl = String(process.env.SUPABASE_PUBLIC_CDN_URL || '').trim();

    if (!rawUrl || !serviceKey || !SAFE_BUCKET_RE.test(bucket)) {
      throw AppError.serviceUnavailable(
        'Almacenamiento Supabase Storage no configurado.',
        'MEDIA_STORAGE_NOT_CONFIGURED'
      );
    }

    let baseUrl: URL;
    let cdnBaseUrl: URL | null = null;
    try {
      baseUrl = assertSafeRemoteEndpointUrl(rawUrl, 'SUPABASE_URL');
      if (rawCdnUrl) {
        cdnBaseUrl = assertSafeRemoteEndpointUrl(rawCdnUrl, 'SUPABASE_PUBLIC_CDN_URL');
      }
    } catch (err) {
      throw AppError.serviceUnavailable(
        err instanceof Error ? err.message : 'Configuración inválida de Supabase Storage.',
        'MEDIA_STORAGE_NOT_CONFIGURED'
      );
    }

    const encodedKey = encodeObjectKeySegments(params.objectKey);
    const uploadEndpoint = `${baseUrl.origin}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedKey}`;

    const response = await fetch(uploadEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': params.mimeType,
        'x-upsert': 'false',
        'cache-control': '31536000'
      },
      body: new Uint8Array(params.buffer)
    });

    if (!response.ok) {
      throw new AppError(
        'No se pudo subir la imagen a Supabase Storage.',
        502,
        'MEDIA_STORAGE_UPLOAD_FAILED'
      );
    }

    const publicUrl = cdnBaseUrl
      ? `${cdnBaseUrl.toString().replace(/\/+$/, '')}/${encodedKey}`
      : `${baseUrl.origin}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodedKey}`;

    return {
      url: publicUrl,
      objectKey: params.objectKey,
      provider: this.provider
    };
  }
}

export class CloudflareR2StorageAdapter implements MediaStorageAdapter {
  public readonly provider = 'r2' as const;

  public async putObject(params: StoragePutObjectParams): Promise<StoragePutObjectResult> {
    const accountId = String(process.env.R2_ACCOUNT_ID || '').trim();
    const rawEndpoint = String(
      process.env.R2_ENDPOINT || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '')
    ).trim();
    const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
    const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
    const bucket = String(process.env.R2_BUCKET || '').trim();
    const rawPublicCdnUrl = String(process.env.R2_PUBLIC_CDN_URL || '').trim();

    if (
      !rawEndpoint ||
      !accessKeyId ||
      !secretAccessKey ||
      !SAFE_BUCKET_RE.test(bucket) ||
      !rawPublicCdnUrl
    ) {
      throw AppError.serviceUnavailable(
        'Almacenamiento Cloudflare R2 no configurado.',
        'MEDIA_STORAGE_NOT_CONFIGURED'
      );
    }

    let endpointUrl: URL;
    let publicCdnUrl: URL;
    try {
      endpointUrl = assertSafeRemoteEndpointUrl(rawEndpoint, 'R2_ENDPOINT');
      publicCdnUrl = assertSafeRemoteEndpointUrl(rawPublicCdnUrl, 'R2_PUBLIC_CDN_URL');
    } catch (err) {
      throw AppError.serviceUnavailable(
        err instanceof Error ? err.message : 'Configuración inválida de Cloudflare R2.',
        'MEDIA_STORAGE_NOT_CONFIGURED'
      );
    }

    const region = 'auto';
    const service = 's3';
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);

    const canonicalUri = `/${encodeRfc3986(bucket)}/${params.objectKey.split('/').map(encodeRfc3986).join('/')}`;
    const payloadHash = sha256Hex(params.buffer);
    const canonicalHeaders =
      `content-type:${params.mimeType}\n` +
      `host:${endpointUrl.host}\n` +
      `x-amz-content-sha256:${payloadHash}\n` +
      `x-amz-date:${amzDate}\n`;
    const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

    const canonicalRequest = `PUT\n${canonicalUri}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
    const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${credentialScope}\n${sha256Hex(canonicalRequest)}`;

    const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, region);
    const kService = hmacSha256(kRegion, service);
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

    const authorization =
      `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const uploadEndpoint = `${endpointUrl.origin}${canonicalUri}`;
    const response = await fetch(uploadEndpoint, {
      method: 'PUT',
      headers: {
        Authorization: authorization,
        'Content-Type': params.mimeType,
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate,
        'Cache-Control': 'public, max-age=31536000, immutable'
      },
      body: new Uint8Array(params.buffer)
    });

    if (!response.ok) {
      throw new AppError('No se pudo subir la imagen a Cloudflare R2.', 502, 'MEDIA_STORAGE_UPLOAD_FAILED');
    }

    const encodedKey = encodeObjectKeySegments(params.objectKey);
    const publicUrl = `${publicCdnUrl.toString().replace(/\/+$/, '')}/${encodedKey}`;

    return {
      url: publicUrl,
      objectKey: params.objectKey,
      provider: this.provider
    };
  }
}

export function resolveMediaStorageAdapter(): MediaStorageAdapter {
  if (customAdapterForTests) {
    return customAdapterForTests;
  }

  const configuredProvider = String(process.env.MEDIA_STORAGE_PROVIDER || '')
    .trim()
    .toLowerCase();

  if (configuredProvider === 'r2') {
    return new CloudflareR2StorageAdapter();
  }
  if (configuredProvider === 'supabase') {
    return new SupabaseStorageAdapter();
  }

  const hasR2 = Boolean(process.env.R2_ACCESS_KEY_ID && process.env.R2_BUCKET);
  if (hasR2) {
    return new CloudflareR2StorageAdapter();
  }

  const hasSupabase = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (hasSupabase) {
    return new SupabaseStorageAdapter();
  }

  throw AppError.serviceUnavailable(
    'El servicio de almacenamiento de imágenes (Supabase Storage o Cloudflare R2) no está configurado.',
    'MEDIA_STORAGE_NOT_CONFIGURED'
  );
}

export async function uploadTenantImage(params: {
  tenantId: string;
  folder: MediaFolder;
  buffer: Buffer;
  declaredMimeType?: string | null;
}): Promise<UploadedMediaPayload> {
  const maxBytes = getMaxMediaUploadBytes();

  if (!Buffer.isBuffer(params.buffer) || params.buffer.length === 0) {
    throw AppError.badRequest('El archivo de imagen está vacío.', 'EMPTY_FILE');
  }

  if (params.buffer.length > maxBytes) {
    throw new AppError(
      `La imagen excede el tamaño máximo permitido (${Math.round((maxBytes / (1024 * 1024)) * 10) / 10} MB).`,
      413,
      'FILE_TOO_LARGE'
    );
  }

  const declared = params.declaredMimeType ? params.declaredMimeType.split(';')[0]?.trim().toLowerCase() : '';
  if (declared && !ALLOWED_DECLARED_MIMES.has(declared)) {
    throw AppError.badRequest(
      'Tipo de archivo no permitido. Solo se aceptan imágenes JPEG, PNG o WebP.',
      'INVALID_IMAGE_MIME'
    );
  }

  const detected = detectImageMimeFromBuffer(params.buffer);
  if (!detected) {
    throw AppError.badRequest(
      'El contenido real del archivo no corresponde a una imagen válida (JPEG, PNG o WebP).',
      'INVALID_IMAGE_MIME'
    );
  }

  const objectKey = buildTenantMediaObjectKey(params.tenantId, params.folder, detected.extension);
  const sha256 = sha256Hex(params.buffer);
  const adapter = resolveMediaStorageAdapter();

  const stored = await adapter.putObject({
    objectKey,
    buffer: params.buffer,
    mimeType: detected.mimeType
  });

  return {
    url: stored.url,
    objectKey: stored.objectKey,
    provider: stored.provider,
    mimeType: detected.mimeType,
    sizeBytes: params.buffer.length,
    sha256
  };
}

function hasForbiddenUrlFieldInObject(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  return Object.keys(obj as Record<string, unknown>).some((key) =>
    FORBIDDEN_URL_FIELDS.has(key.toLowerCase())
  );
}

const rawUploadBodyParser = express.raw({
  type: () => true,
  limit: HARD_MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES
});

async function parseMultipartUpload(
  contentType: string,
  rawBody: Buffer,
  defaultFolder: MediaFolder
): Promise<ParsedUploadedMedia> {
  const virtualRequest = new Request('http://upload.local/media', {
    method: 'POST',
    headers: { 'content-type': contentType },
    body: new Uint8Array(rawBody)
  });

  let formData: FormData;
  try {
    formData = await virtualRequest.formData();
  } catch {
    throw AppError.badRequest('Formulario multipart/form-data inválido.', 'INVALID_MULTIPART_BODY');
  }

  let selectedFile: File | null = null;
  let folder: MediaFolder = defaultFolder;
  let productId: string | null = null;
  let assetType: 'logo' | 'favicon' | null = null;

  for (const [fieldName, value] of formData.entries()) {
    const normalizedField = fieldName.toLowerCase();

    if (FORBIDDEN_URL_FIELDS.has(normalizedField)) {
      throw AppError.badRequest(
        'No se permite enviar URLs remotas para descarga en servidor (bloqueo anti-SSRF).',
        'SSRF_URL_UPLOAD_FORBIDDEN'
      );
    }

    if (typeof value === 'string') {
      if (normalizedField === 'file' || normalizedField === 'image') {
        throw AppError.badRequest(
          'El campo de archivo debe enviarse como binario, nunca como URL o texto (bloqueo anti-SSRF).',
          'SSRF_URL_UPLOAD_FORBIDDEN'
        );
      }
      if (normalizedField === 'folder' && (value === 'branding' || value === 'products')) {
        folder = value;
      } else if (normalizedField === 'productid' && value.trim()) {
        productId = value.trim();
      } else if (normalizedField === 'assettype' && (value === 'logo' || value === 'favicon')) {
        assetType = value;
      }
      continue;
    }

    if (
      (normalizedField === 'file' || normalizedField === 'image' || selectedFile === null) &&
      typeof value.arrayBuffer === 'function'
    ) {
      selectedFile = value;
    }
  }

  if (!selectedFile) {
    throw AppError.badRequest('Debes adjuntar un archivo de imagen en el campo "file".', 'FILE_REQUIRED');
  }

  const buffer = Buffer.from(await selectedFile.arrayBuffer());
  return {
    buffer,
    declaredMimeType: selectedFile.type || null,
    originalFilename: selectedFile.name || null,
    folder,
    productId,
    assetType
  };
}

/**
 * Middleware de parseo estricto de subida binaria (anti-SSRF).
 * Rechaza cualquier intento de envío por JSON/urlencoded o campos URL en multipart.
 */
export function createMediaUploadParser(defaultFolder: MediaFolder = 'products') {
  return function parseMediaUploadMiddleware(req: Request, res: Response, next: NextFunction): void {
    const contentType = String(req.headers['content-type'] || '').toLowerCase();

    if (
      contentType.includes('application/json') ||
      contentType.includes('application/x-www-form-urlencoded')
    ) {
      if (hasForbiddenUrlFieldInObject(req.body)) {
        next(
          AppError.badRequest(
            'Subida mediante URL externa prohibida (bloqueo anti-SSRF). Adjunta el binario de imagen.',
            'SSRF_URL_UPLOAD_FORBIDDEN'
          )
        );
        return;
      }
      next(
        AppError.badRequest(
          'Formato inválido para subida de imágenes. Usa multipart/form-data con archivo binario (anti-SSRF).',
          'SSRF_URL_UPLOAD_FORBIDDEN'
        )
      );
      return;
    }

    rawUploadBodyParser(req, res, async (rawErr?: unknown) => {
      if (rawErr) {
        const errLike = rawErr as { type?: string; status?: number };
        if (errLike?.type === 'entity.too.large' || errLike?.status === 413) {
          next(new AppError('El archivo excede el tamaño máximo permitido.', 413, 'FILE_TOO_LARGE'));
          return;
        }
        next(rawErr);
        return;
      }

      try {
        const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

        if (contentType.includes('multipart/form-data')) {
          res.locals.uploadedMedia = await parseMultipartUpload(contentType, rawBody, defaultFolder);
          next();
          return;
        }

        if (contentType.startsWith('image/') || contentType.startsWith('application/octet-stream')) {
          const queryFolder = req.query.folder === 'branding' ? 'branding' : defaultFolder;
          const queryProductId =
            typeof req.query.productId === 'string' && req.query.productId.trim()
              ? req.query.productId.trim()
              : null;
          const queryAssetType =
            req.query.assetType === 'logo' || req.query.assetType === 'favicon' ? req.query.assetType : null;

          res.locals.uploadedMedia = {
            buffer: rawBody,
            declaredMimeType: contentType.split(';')[0]?.trim() || null,
            originalFilename: null,
            folder: queryFolder,
            productId: queryProductId,
            assetType: queryAssetType
          } satisfies ParsedUploadedMedia;
          next();
          return;
        }

        throw AppError.badRequest(
          'Content-Type no soportado para subida de imágenes. Usa multipart/form-data.',
          'INVALID_IMAGE_MIME'
        );
      } catch (err) {
        next(err);
      }
    });
  };
}
