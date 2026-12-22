import crypto from 'node:crypto';
import { AppError } from '../../../shared/errors/AppError';
import { assertSafeRemoteEndpointUrl } from '../../../shared/security/mediaUrl';

export type PrivateDteStorageProviderName = 'supabase' | 'r2';

export interface PrivateDtePutParams {
  objectKey: string;
  buffer: Buffer;
  mimeType: 'application/pdf' | 'application/xml';
}

export interface PrivateDteStorageAdapter {
  readonly provider: PrivateDteStorageProviderName;
  putPrivateObject(
    params: PrivateDtePutParams
  ): Promise<{ objectKey: string; provider: PrivateDteStorageProviderName }>;
  getPrivateObject(objectKey: string): Promise<Buffer | null>;
}

const TENANT_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const ORDER_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_BUCKET_RE = /^[a-zA-Z0-9._-]{1,64}$/;

let customPrivateDteStorageAdapter: PrivateDteStorageAdapter | null = null;

export function setPrivateDteStorageAdapterForTests(adapter: PrivateDteStorageAdapter | null): void {
  customPrivateDteStorageAdapter = adapter;
}

export function buildTenantDteObjectKey(
  tenantId: string,
  orderId: string,
  folio: number,
  extension: 'pdf' | 'xml'
): string {
  const cleanTenant = String(tenantId || '').trim();
  const cleanOrderId = String(orderId || '').trim();
  if (!TENANT_ID_RE.test(cleanTenant)) {
    throw AppError.badRequest(
      'Identificador de tenant inválido para almacenamiento DTE.',
      'INVALID_TENANT_ID'
    );
  }
  if (!ORDER_ID_RE.test(cleanOrderId)) {
    throw AppError.badRequest('Identificador de orden inválido para almacenamiento DTE.', 'INVALID_ORDER_ID');
  }
  const safeFolio = Math.max(1, Math.round(Number(folio) || 1));
  return `tenants/${cleanTenant}/dte/${cleanOrderId}-folio-${safeFolio}.${extension}`;
}

export function assertDteStorageKeyBelongsToTenant(tenantId: string, objectKey: string): string {
  const cleanTenant = String(tenantId || '').trim();
  const cleanKey = String(objectKey || '').trim();

  if (!TENANT_ID_RE.test(cleanTenant)) {
    throw AppError.badRequest('Tenant inválido para acceso DTE.', 'INVALID_TENANT_ID');
  }

  const expectedPrefix = `tenants/${cleanTenant}/dte/`;
  if (
    !cleanKey ||
    cleanKey.includes('..') ||
    cleanKey.includes('\\') ||
    !cleanKey.startsWith(expectedPrefix)
  ) {
    throw AppError.forbidden(
      'La ruta del documento tributario no pertenece al tenant activo.',
      'TENANT_ISOLATION_VIOLATION'
    );
  }

  return cleanKey;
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

export class SupabasePrivateDteStorageAdapter implements PrivateDteStorageAdapter {
  public readonly provider = 'supabase' as const;

  private getConfig(): { baseUrl: URL; serviceKey: string; bucket: string } {
    const rawUrl = String(process.env.SUPABASE_URL || '').trim();
    const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const bucket = String(process.env.DTE_STORAGE_BUCKET || 'private-dte').trim();

    if (!rawUrl || !serviceKey || !SAFE_BUCKET_RE.test(bucket)) {
      throw AppError.serviceUnavailable(
        'Almacenamiento privado Supabase Storage para DTE no configurado.',
        'DTE_STORAGE_NOT_CONFIGURED'
      );
    }

    try {
      const baseUrl = assertSafeRemoteEndpointUrl(rawUrl, 'SUPABASE_URL');
      return { baseUrl, serviceKey, bucket };
    } catch (err) {
      throw AppError.serviceUnavailable(
        err instanceof Error ? err.message : 'Configuración inválida de Supabase Storage para DTE.',
        'DTE_STORAGE_NOT_CONFIGURED'
      );
    }
  }

  public async putPrivateObject(params: PrivateDtePutParams) {
    const { baseUrl, serviceKey, bucket } = this.getConfig();
    const encodedKey = encodeObjectKeySegments(params.objectKey);
    const uploadEndpoint = `${baseUrl.origin}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedKey}`;

    const response = await fetch(uploadEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': params.mimeType,
        'x-upsert': 'true',
        'cache-control': 'private, max-age=300'
      },
      body: new Uint8Array(params.buffer)
    });

    if (!response.ok) {
      throw new AppError(
        'No se pudo almacenar el documento DTE en Storage privado (Supabase).',
        502,
        'DTE_STORAGE_UPLOAD_FAILED'
      );
    }

    return {
      objectKey: params.objectKey,
      provider: this.provider
    };
  }

  public async getPrivateObject(objectKey: string): Promise<Buffer | null> {
    const { baseUrl, serviceKey, bucket } = this.getConfig();
    const encodedKey = encodeObjectKeySegments(objectKey);
    const endpoint = `${baseUrl.origin}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${encodedKey}`;

    const response = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey
      }
    });

    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new AppError(
        'No se pudo recuperar el documento DTE desde Storage privado (Supabase).',
        502,
        'DTE_STORAGE_READ_FAILED'
      );
    }

    return Buffer.from(await response.arrayBuffer());
  }
}

export class CloudflareR2PrivateDteStorageAdapter implements PrivateDteStorageAdapter {
  public readonly provider = 'r2' as const;

  private getConfig(): {
    endpointUrl: URL;
    accessKeyId: string;
    secretAccessKey: string;
    bucket: string;
  } {
    const accountId = String(process.env.R2_ACCOUNT_ID || '').trim();
    const rawEndpoint = String(
      process.env.R2_ENDPOINT || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '')
    ).trim();
    const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
    const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
    const bucket = String(process.env.DTE_R2_BUCKET || process.env.R2_BUCKET || '').trim();

    if (!rawEndpoint || !accessKeyId || !secretAccessKey || !SAFE_BUCKET_RE.test(bucket)) {
      throw AppError.serviceUnavailable(
        'Almacenamiento privado Cloudflare R2 para DTE no configurado.',
        'DTE_STORAGE_NOT_CONFIGURED'
      );
    }

    try {
      const endpointUrl = assertSafeRemoteEndpointUrl(rawEndpoint, 'R2_ENDPOINT');
      return { endpointUrl, accessKeyId, secretAccessKey, bucket };
    } catch (err) {
      throw AppError.serviceUnavailable(
        err instanceof Error ? err.message : 'Configuración inválida de Cloudflare R2 para DTE.',
        'DTE_STORAGE_NOT_CONFIGURED'
      );
    }
  }

  private buildSignedHeaders(params: {
    method: 'PUT' | 'GET';
    objectKey: string;
    payload: Buffer;
    contentType?: string;
    config: { endpointUrl: URL; accessKeyId: string; secretAccessKey: string; bucket: string };
  }): { endpoint: string; headers: Record<string, string> } {
    const { endpointUrl, accessKeyId, secretAccessKey, bucket } = params.config;
    const region = 'auto';
    const service = 's3';
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);

    const canonicalUri = `/${encodeRfc3986(bucket)}/${params.objectKey.split('/').map(encodeRfc3986).join('/')}`;
    const payloadHash = sha256Hex(params.payload);

    const headerLines: string[] = [];
    const signedNames: string[] = [];
    if (params.contentType) {
      headerLines.push(`content-type:${params.contentType}`);
      signedNames.push('content-type');
    }
    headerLines.push(`host:${endpointUrl.host}`);
    signedNames.push('host');
    headerLines.push(`x-amz-content-sha256:${payloadHash}`);
    signedNames.push('x-amz-content-sha256');
    headerLines.push(`x-amz-date:${amzDate}`);
    signedNames.push('x-amz-date');

    const canonicalHeaders = `${headerLines.join('\n')}\n`;
    const signedHeaders = signedNames.join(';');
    const canonicalRequest = `${params.method}\n${canonicalUri}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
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

    return {
      endpoint: `${endpointUrl.origin}${canonicalUri}`,
      headers: {
        Authorization: authorization,
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate,
        ...(params.contentType ? { 'Content-Type': params.contentType } : {})
      }
    };
  }

  public async putPrivateObject(params: PrivateDtePutParams) {
    const config = this.getConfig();
    const signed = this.buildSignedHeaders({
      method: 'PUT',
      objectKey: params.objectKey,
      payload: params.buffer,
      contentType: params.mimeType,
      config
    });

    const response = await fetch(signed.endpoint, {
      method: 'PUT',
      headers: {
        ...signed.headers,
        'Cache-Control': 'private, max-age=300'
      },
      body: new Uint8Array(params.buffer)
    });

    if (!response.ok) {
      throw new AppError(
        'No se pudo almacenar el documento DTE en Storage privado (R2).',
        502,
        'DTE_STORAGE_UPLOAD_FAILED'
      );
    }

    return {
      objectKey: params.objectKey,
      provider: this.provider
    };
  }

  public async getPrivateObject(objectKey: string): Promise<Buffer | null> {
    const config = this.getConfig();
    const signed = this.buildSignedHeaders({
      method: 'GET',
      objectKey,
      payload: Buffer.alloc(0),
      config
    });

    const response = await fetch(signed.endpoint, {
      method: 'GET',
      headers: signed.headers
    });

    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new AppError(
        'No se pudo recuperar el documento DTE desde Storage privado (R2).',
        502,
        'DTE_STORAGE_READ_FAILED'
      );
    }

    return Buffer.from(await response.arrayBuffer());
  }
}

export function resolvePrivateDteStorageAdapter(): PrivateDteStorageAdapter {
  if (customPrivateDteStorageAdapter) {
    return customPrivateDteStorageAdapter;
  }

  const configuredProvider = String(
    process.env.DTE_STORAGE_PROVIDER || process.env.MEDIA_STORAGE_PROVIDER || ''
  )
    .trim()
    .toLowerCase();

  if (configuredProvider === 'r2') {
    return new CloudflareR2PrivateDteStorageAdapter();
  }
  if (configuredProvider === 'supabase') {
    return new SupabasePrivateDteStorageAdapter();
  }

  const hasR2 = Boolean(process.env.R2_ACCESS_KEY_ID && (process.env.DTE_R2_BUCKET || process.env.R2_BUCKET));
  if (hasR2) {
    return new CloudflareR2PrivateDteStorageAdapter();
  }

  const hasSupabase = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (hasSupabase) {
    return new SupabasePrivateDteStorageAdapter();
  }

  throw AppError.serviceUnavailable(
    'El almacenamiento privado de documentos DTE (Supabase Storage o Cloudflare R2) no está configurado.',
    'DTE_STORAGE_NOT_CONFIGURED'
  );
}

export async function uploadPrivateDteArtifact(params: {
  tenantId: string;
  orderId: string;
  folio: number;
  extension: 'pdf' | 'xml';
  buffer: Buffer;
}): Promise<{ objectKey: string; provider: PrivateDteStorageProviderName }> {
  const objectKey = buildTenantDteObjectKey(params.tenantId, params.orderId, params.folio, params.extension);
  const adapter = resolvePrivateDteStorageAdapter();
  return adapter.putPrivateObject({
    objectKey,
    buffer: params.buffer,
    mimeType: params.extension === 'pdf' ? 'application/pdf' : 'application/xml'
  });
}

export async function downloadPrivateDteArtifact(
  tenantId: string,
  objectKey: string
): Promise<Buffer | null> {
  const verifiedKey = assertDteStorageKeyBelongsToTenant(tenantId, objectKey);
  const adapter = resolvePrivateDteStorageAdapter();
  return adapter.getPrivateObject(verifiedKey);
}
