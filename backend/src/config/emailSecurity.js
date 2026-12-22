const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { prisma } = require('./db');

const { getJwtSecret: resolveTokenSecret } = require('./jwtSecret');

const PLACEHOLDER_DOMAINS = new Set([
  'tudominio.cl',
  'tudominio.com',
  'example.invalid',
  'invalid.local',
  'test.invalid'
]);

/**
 * Elimina saltos de línea (\r, \n) y caracteres de control para prevenir
 * ataques de Email Header Injection (Bcc/Cc/Subject spoofing).
 */
function sanitizeEmailHeader(value, maxLen = 180) {
  return String(value ?? '')
    .replace(/[\r\n\0\x0B\x0C\x1F\x7F]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Limpia textos libres ingresados por usuarios antes de mostrarlos en plantillas HTML.
 */
function sanitizeTextField(value, maxLen = 250) {
  return String(value ?? '')
    .replace(/[\0\x0B\x0C\x1F\x7F]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Permite únicamente esquemas seguros (http://, https:// o cid:) en enlaces o imágenes.
 */
function sanitizeSafeUrl(url) {
  const clean = sanitizeEmailHeader(url, 600);
  if (!clean) return '';
  if (/^(https?:\/\/|cid:)/i.test(clean)) {
    return clean;
  }
  return '';
}

/**
 * Valida y normaliza una dirección de correo electrónico en el servidor.
 * Rechaza caracteres de control, encabezados inyectados, dominios placeholder y sintaxis inválida.
 */
function validateAndNormalizeEmail(rawEmail) {
  if (typeof rawEmail !== 'string') {
    return { valid: false, email: '', reason: 'El correo electrónico debe ser texto válido.' };
  }

  if (/[\r\n\0\t]/.test(rawEmail)) {
    return {
      valid: false,
      email: '',
      reason: 'El correo contiene caracteres de control no permitidos.'
    };
  }

  const normalized = rawEmail.trim().toLowerCase();
  if (!normalized) {
    return { valid: false, email: '', reason: 'El correo electrónico es obligatorio.' };
  }

  if (normalized.length > 254) {
    return {
      valid: false,
      email: '',
      reason: 'El correo electrónico excede la longitud máxima permitida.'
    };
  }

  if (/[\s,;<>()[\]\\"]/.test(normalized)) {
    return {
      valid: false,
      email: '',
      reason: 'Formato de correo inválido: contiene espacios o símbolos no permitidos.'
    };
  }

  const atParts = normalized.split('@');
  if (atParts.length !== 2) {
    return { valid: false, email: '', reason: 'Formato de correo electrónico inválido.' };
  }

  const [localPart, domain] = atParts;
  if (!localPart || localPart.length > 64 || localPart.startsWith('.') || localPart.endsWith('.') || localPart.includes('..')) {
    return { valid: false, email: '', reason: 'La dirección de correo no tiene un formato válido.' };
  }

  if (
    !domain ||
    domain.length > 253 ||
    domain.startsWith('.') ||
    domain.endsWith('.') ||
    domain.includes('..') ||
    !domain.includes('.')
  ) {
    return { valid: false, email: '', reason: 'El dominio del correo electrónico no es válido.' };
  }

  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(normalized)) {
    return { valid: false, email: '', reason: 'El formato del correo electrónico no es válido.' };
  }

  const labels = domain.split('.');
  const tld = labels[labels.length - 1];
  if (!tld || tld.length < 2 || !/^[a-z]{2,24}$/i.test(tld)) {
    return { valid: false, email: '', reason: 'El dominio del correo debe finalizar en una extensión válida.' };
  }

  if (PLACEHOLDER_DOMAINS.has(domain)) {
    return {
      valid: false,
      email: '',
      reason: 'Debes ingresar un correo electrónico real, no un dominio de ejemplo.'
    };
  }

  return { valid: true, email: normalized };
}

function hashVerificationToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

/**
 * Crea un token criptográficamente seguro de verificación de cuenta (un solo uso, expiración corta 15-60 min).
 */
async function createEmailVerificationToken(userId, ttlMinutes = 30) {
  if (!userId) {
    throw new Error('userId requerido para emitir token de verificación.');
  }

  const clampedTtl = Math.max(15, Math.min(60, Number(ttlMinutes) || 30));
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashVerificationToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + clampedTtl * 60 * 1000);

  await prisma.$transaction([
    prisma.emailVerificationToken.updateMany({
      where: { userId: String(userId), usedAt: null },
      data: { usedAt: now }
    }),
    prisma.emailVerificationToken.create({
      data: {
        userId: String(userId),
        tokenHash,
        expiresAt
      }
    })
  ]);

  return {
    rawToken,
    expiresAt,
    ttlMinutes: clampedTtl
  };
}

/**
 * Consume un token de verificación de cuenta: valida hash SHA-256, uso único y caducidad.
 */
async function consumeEmailVerificationToken(rawToken) {
  const clean = String(rawToken || '').trim();
  if (!/^[a-f0-9]{64}$/i.test(clean)) {
    return { ok: false, reason: 'invalid' };
  }

  const tokenHash = hashVerificationToken(clean.toLowerCase());
  const now = new Date();

  const record = await prisma.emailVerificationToken.findUnique({
    where: { tokenHash }
  });
  if (!record) return { ok: false, reason: 'invalid' };
  if (record.usedAt) return { ok: false, reason: 'used' };
  if (new Date(record.expiresAt) <= now) return { ok: false, reason: 'expired' };

  await prisma.$transaction([
    prisma.emailVerificationToken.update({
      where: { id: record.id },
      data: { usedAt: now }
    }),
    prisma.user.update({
      where: { id: record.userId },
      data: { emailVerified: true, emailVerifiedAt: now }
    })
  ]);

  return { ok: true, userId: record.userId };
}

/**
 * Genera un token firmado HMAC-JWT para revocación directa de consentimiento promocional (Ley N° 21.719).
 */
function createMarketingUnsubscribeToken(userId, email = '') {
  if (!userId) return '';
  return jwt.sign(
    {
      purpose: 'marketing_unsubscribe',
      userId: String(userId),
      email: String(email || '').trim().toLowerCase()
    },
    resolveTokenSecret(),
    { expiresIn: '90d' }
  );
}

/**
 * Verifica y decodifica un token de baja de comunicaciones promocionales.
 */
function verifyMarketingUnsubscribeToken(rawToken) {
  try {
    const clean = String(rawToken || '').trim();
    if (!clean) return { ok: false, reason: 'missing' };
    const decoded = jwt.verify(clean, resolveTokenSecret(), { algorithms: ['HS256'] });
    if (!decoded || decoded.purpose !== 'marketing_unsubscribe' || !decoded.userId) {
      return { ok: false, reason: 'invalid' };
    }
    return {
      ok: true,
      userId: String(decoded.userId),
      email: String(decoded.email || '').trim().toLowerCase()
    };
  } catch (err) {
    return { ok: false, reason: err?.name === 'TokenExpiredError' ? 'expired' : 'invalid' };
  }
}

module.exports = {
  sanitizeEmailHeader,
  sanitizeTextField,
  sanitizeSafeUrl,
  validateAndNormalizeEmail,
  createEmailVerificationToken,
  consumeEmailVerificationToken,
  createMarketingUnsubscribeToken,
  verifyMarketingUnsubscribeToken
};
