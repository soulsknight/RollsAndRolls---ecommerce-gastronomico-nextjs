import crypto from 'node:crypto';
import { AppError } from '../../shared/errors/AppError';

const VAULT_VERSION = 'v1';
const CIPHER_ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;

export interface VaultAadContext {
  tenantId: string;
  provider: string;
}

export const SECRET_FIELD_NAMES = new Set<string>([
  'accessToken',
  'webhookSecret',
  'apiKey',
  'googleMapsServerKey',
  'resendApiKey',
  'smtpPass',
  'certificateBase64',
  'certificatePassword',
  'cafBoletaXml',
  'cafFacturaXml',
  'secretsEncrypted',
  'secrets',
  'password',
  'secret'
]);

const HEX_256_RE = /^[0-9a-fA-F]{64}$/;
const BASE64_256_RE = /^(?:[A-Za-z0-9+/]{43}=|[A-Za-z0-9+/]{44}|[A-Za-z0-9+/]{42}==)$/;

export function isSecretFieldName(fieldName: string): boolean {
  const lower = String(fieldName || '')
    .trim()
    .toLowerCase();
  for (const name of SECRET_FIELD_NAMES) {
    if (name.toLowerCase() === lower) {
      return true;
    }
  }
  return false;
}

/**
 * Resuelve la clave maestra AES-256 (32 bytes) desde `TENANT_SECRETS_KEY`.
 * Soporta hex de 64 chars, base64 de 32 bytes (con o sin prefijo `base64:`),
 * o passphrase UTF-8 >= 32 bytes derivada con SHA-256.
 */
export function getTenantSecretsKey(): Buffer {
  const raw = String(process.env.TENANT_SECRETS_KEY || '').trim();
  if (!raw) {
    throw AppError.serviceUnavailable(
      'La llave maestra TENANT_SECRETS_KEY no está configurada en el entorno.',
      'TENANT_SECRETS_KEY_MISSING'
    );
  }

  if (HEX_256_RE.test(raw)) {
    return Buffer.from(raw, 'hex');
  }

  if (raw.startsWith('base64:')) {
    const decoded = Buffer.from(raw.slice(7).trim(), 'base64');
    if (decoded.length === 32) {
      return decoded;
    }
    throw AppError.serviceUnavailable(
      'TENANT_SECRETS_KEY en formato base64: debe decodificar exactamente a 32 bytes.',
      'INVALID_TENANT_SECRETS_KEY'
    );
  }

  if (BASE64_256_RE.test(raw)) {
    const decoded = Buffer.from(raw, 'base64');
    if (decoded.length === 32) {
      return decoded;
    }
  }

  if (Buffer.byteLength(raw, 'utf8') >= 32) {
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }

  throw AppError.serviceUnavailable(
    'TENANT_SECRETS_KEY inválida: se requieren al menos 32 bytes o 64 caracteres hexadecimales.',
    'INVALID_TENANT_SECRETS_KEY'
  );
}

function buildAadBuffer(aadContext: VaultAadContext): Buffer {
  const tenantId = String(aadContext.tenantId || '').trim();
  const provider = String(aadContext.provider || '').trim();
  if (!tenantId || !provider) {
    throw AppError.badRequest('Contexto AAD inválido para cifrado de secretos.', 'INVALID_VAULT_AAD');
  }
  return Buffer.from(`${tenantId}:${provider}`, 'utf8');
}

function normalizeSecretMap(payload: Record<string, string>): Record<string, string> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw AppError.badRequest(
      'Los secretos deben ser un objeto plano clave-valor.',
      'INVALID_SECRETS_PAYLOAD'
    );
  }

  const normalized: Record<string, string> = {};
  for (const [key, val] of Object.entries(payload)) {
    const cleanKey = String(key || '').trim();
    if (!cleanKey) continue;
    if (typeof val !== 'string') {
      throw AppError.badRequest(
        `El secreto "${cleanKey}" debe ser una cadena de texto.`,
        'INVALID_SECRETS_PAYLOAD'
      );
    }
    if (val.length > 0) {
      normalized[cleanKey] = val;
    }
  }
  return normalized;
}

/**
 * Cifra un mapa clave-valor de secretos usando AES-256-GCM con IV aleatorio de 96 bits,
 * AuthTag de 128 bits y AAD opcional ligado a `(tenantId, provider)`.
 * Formato resultante: `v1:<iv_b64url>:<authTag_b64url>:<ciphertext_b64url>`
 */
export function encryptTenantSecrets(payload: Record<string, string>, aadContext?: VaultAadContext): string {
  const key = getTenantSecretsKey();
  const cleanPayload = normalizeSecretMap(payload);
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);

  const cipher = crypto.createCipheriv(CIPHER_ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES
  });

  if (aadContext) {
    cipher.setAAD(buildAadBuffer(aadContext));
  }

  const plaintext = Buffer.from(JSON.stringify(cleanPayload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    VAULT_VERSION,
    iv.toString('base64url'),
    authTag.toString('base64url'),
    encrypted.toString('base64url')
  ].join(':');
}

/**
 * Descifra secretos previamente cifrados con `encryptTenantSecrets`.
 * Nunca expone el ciphertext ni el secreto en errores o trazas.
 */
export function decryptTenantSecrets(
  encryptedPayload: string,
  aadContext?: VaultAadContext
): Record<string, string> {
  if (typeof encryptedPayload !== 'string' || !encryptedPayload.trim()) {
    throw new AppError('Payload cifrado vacío o inválido.', 500, 'SECRET_DECRYPTION_FAILED');
  }

  const parts = encryptedPayload.trim().split(':');
  if (parts.length !== 4 || parts[0] !== VAULT_VERSION || !parts[1] || !parts[2] || !parts[3]) {
    throw new AppError('Formato de bóveda cifrada inválido.', 500, 'SECRET_DECRYPTION_FAILED');
  }

  const key = getTenantSecretsKey();

  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const authTag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');

    if (
      iv.length !== IV_LENGTH_BYTES ||
      authTag.length !== AUTH_TAG_LENGTH_BYTES ||
      ciphertext.length === 0
    ) {
      throw new Error('Invalid cipher component length');
    }

    const decipher = crypto.createDecipheriv(CIPHER_ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_LENGTH_BYTES
    });

    if (aadContext) {
      decipher.setAAD(buildAadBuffer(aadContext));
    }
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString('utf8')) as unknown;

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Invalid decrypted secret structure');
    }

    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.length > 0) {
        result[k] = v;
      }
    }
    return result;
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    throw new AppError(
      'No se pudieron descifrar las credenciales almacenadas del tenant.',
      500,
      'SECRET_DECRYPTION_FAILED'
    );
  }
}

export function extractConfiguredSecretKeys(
  encryptedPayload: string | null | undefined,
  aadContext?: VaultAadContext
): string[] {
  if (!encryptedPayload) return [];
  try {
    const decrypted = decryptTenantSecrets(encryptedPayload, aadContext);
    return Object.keys(decrypted).sort();
  } catch {
    return [];
  }
}

/**
 * Redacta recursivamente cualquier llave sensible para evitar filtraciones en respuestas o logs.
 */
export function redactSensitiveObject<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => redactSensitiveObject(item)) as unknown as T;
  }
  if (!input || typeof input !== 'object') {
    return input;
  }
  const output: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (isSecretFieldName(k)) {
      output[k] = '[REDACTED]';
    } else if (v && typeof v === 'object') {
      output[k] = redactSensitiveObject(v);
    } else {
      output[k] = v;
    }
  }
  return output as T;
}
