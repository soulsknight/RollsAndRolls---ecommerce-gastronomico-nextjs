import net from 'node:net';
import { z } from 'zod';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  '0.0.0.0',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  'kubernetes.default',
  'kubernetes.default.svc'
]);

const BLOCKED_HOST_SUFFIXES = ['.local', '.localhost', '.internal', '.localdomain', '.home.arpa'];

function isPrivateOrReservedIpv4(ip: string): boolean {
  const octets = ip.split('.').map((part) => Number(part));
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }

  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // Link-local y AWS/GCP metadata (169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918
  if (a === 192 && b === 168) return true; // RFC 1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast / reservado
  return false;
}

function isPrivateOrReservedIpv6(rawHost: string): boolean {
  const host = rawHost.toLowerCase();
  if (host === '::' || host === '::1') return true;
  if (host.startsWith('::ffff:')) return true; // IPv4-mapped IPv6
  if (host.startsWith('fc') || host.startsWith('fd')) return true; // ULA fc00::/7
  if (/^fe[89ab]/.test(host)) return true; // Link-local fe80::/10
  return false;
}

export function isBlockedInternalHost(hostname: string): boolean {
  let clean = String(hostname || '')
    .trim()
    .toLowerCase();
  if (!clean) return true;

  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1);
  }
  clean = clean.replace(/\.+$/, '');

  if (!clean || BLOCKED_HOSTNAMES.has(clean)) {
    return true;
  }
  if (BLOCKED_HOST_SUFFIXES.some((suffix) => clean.endsWith(suffix))) {
    return true;
  }

  if (net.isIPv4(clean)) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (net.isIPv6(clean)) {
    return isPrivateOrReservedIpv6(clean);
  }

  // Bloquear hostnames de una sola etiqueta (ej. http://redis, http://postgres, http://metadata)
  if (!clean.includes('.')) {
    return true;
  }

  // Bloquear representaciones numéricas o hexadecimales
  if (/^\d+$/.test(clean) || /^0x[0-9a-f]+$/i.test(clean)) {
    return true;
  }

  return false;
}

export function validateSafeMediaUrl(rawUrl: string): { valid: boolean; reason?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'La URL de imagen no puede estar vacía.' };
  }

  if (/[\u0000-\u001f\u007f\s\\]/.test(trimmed)) {
    return { valid: false, reason: 'La URL de imagen contiene caracteres o espacios inválidos.' };
  }

  // Rutas relativas seguras servidas desde el propio dominio (ej. /assets/products/p15.jpg)
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('..')) {
      return { valid: false, reason: 'Ruta relativa de imagen inválida.' };
    }
    return { valid: true };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'La URL de imagen no tiene un formato válido.' };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      reason: 'Solo se permiten rutas relativas seguras (/assets/...) o URLs HTTPS públicas.'
    };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'La URL de imagen no puede contener credenciales.' };
  }

  if (isBlockedInternalHost(parsed.hostname)) {
    return { valid: false, reason: 'Host de imagen no permitido (bloqueo anti-SSRF).' };
  }

  return { valid: true };
}

export function assertSafeRemoteEndpointUrl(rawUrl: string, envVarName: string): URL {
  const trimmed = String(rawUrl || '').trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${envVarName} debe ser una URL HTTPS válida.`);
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error(`${envVarName} debe usar protocolo HTTPS sin credenciales embebidas.`);
  }

  if (isBlockedInternalHost(parsed.hostname)) {
    throw new Error(`${envVarName} apunta a un host interno o reservado no permitido.`);
  }

  return parsed;
}

export const safeMediaUrlSchema = z
  .string({ error: 'La URL de imagen debe ser una cadena válida.' })
  .trim()
  .min(1, 'La URL de imagen no puede estar vacía.')
  .max(500, 'La URL de imagen no puede superar 500 caracteres.')
  .superRefine((val, ctx) => {
    const check = validateSafeMediaUrl(val);
    if (!check.valid) {
      ctx.addIssue({
        code: 'custom',
        message: check.reason || 'URL de imagen inválida.'
      });
    }
  });
