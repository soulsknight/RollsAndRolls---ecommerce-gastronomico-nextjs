const { isDedicated } = require('./deployment');

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function extractOrigin(rawUrl) {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).origin;
  } catch (_) {
    return rawUrl.replace(/\/$/, '');
  }
}

function parseAllowedOriginsEnv() {
  const raw = String(process.env.ALLOWED_ORIGINS || '').trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item && !item.includes('*'))
    .map((item) => extractOrigin(item))
    .filter(Boolean);
}

/**
 * M8.2 (modo dedicado): lista cerrada. Solo FRONTEND_URL, BACKEND_URL y ALLOWED_ORIGINS exactos con esquema
 * (los comodines hacen abortar el arranque). Sin *.vercel.app, túneles ni red local; solo http://localhost
 * fuera de producción.
 */
function isAllowedDedicatedOrigin(origin) {
  const isProd = process.env.NODE_ENV === 'production';
  const exact = [process.env.FRONTEND_URL, process.env.BACKEND_URL]
    .map((value) => extractOrigin(value || ''))
    .filter((value) => /^https?:\/\//i.test(value));
  if (exact.includes(origin)) return true;
  if (parseAllowedOriginsEnv().filter((item) => /^https?:\/\//i.test(item)).includes(origin)) return true;
  return !isProd && /^http:\/\/localhost(:\d+)?$/.test(origin);
}

function isAllowedFrontendOrigin(origin) {
  if (!origin || String(origin).includes('*')) return false;
  if (isDedicated()) return isAllowedDedicatedOrigin(origin);
  const isProd = process.env.NODE_ENV === 'production';
  const configuredFrontend = extractOrigin(process.env.FRONTEND_URL || '');
  const configuredBackend = extractOrigin(
    process.env.BACKEND_URL || (isProd ? '' : `http://localhost:${process.env.PORT || 3000}`)
  );
  const extraAllowed = parseAllowedOriginsEnv();

  if (configuredFrontend && origin === configuredFrontend) return true;
  if (configuredBackend && origin === configuredBackend) return true;
  if (extraAllowed.includes(origin)) return true;

  // AUD-10: en producción SOLO se permiten orígenes explícitos (FRONTEND_URL, BACKEND_URL y ALLOWED_ORIGINS).
  if (isProd) {
    return false;
  }

  if (
    origin === 'http://localhost:5500' ||
    origin === 'http://127.0.0.1:5500' ||
    origin === 'http://localhost:3000' ||
    origin === 'http://127.0.0.1:3000'
  ) {
    return true;
  }

  const isLocalDevOrigin =
    /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?$/.test(
      origin
    );

  const isTailscaleFunnelDev = origin.endsWith('.ts.net');
  const isLocalTenantOrigin = /^https?:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.local(:\d+)?$/i.test(origin);

  if (
    isLocalDevOrigin ||
    isTailscaleFunnelDev ||
    isLocalTenantOrigin ||
    origin.endsWith('.vercel.app') ||
    origin.endsWith('.lhr.life') ||
    origin.endsWith('.ngrok-free.app') ||
    origin.endsWith('.trycloudflare.com')
  ) {
    return true;
  }

  return false;
}

function getDefaultFrontendBase() {
  return (
    process.env.FRONTEND_URL || `http://localhost:${process.env.PORT || 3000}`
  ).replace(/\/$/, '');
}

function resolveFrontendBaseUrl(req) {
  const defaultBase = getDefaultFrontendBase();
  const raw = req?.headers?.referer || req?.headers?.origin || '';
  if (!raw) return defaultBase;

  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol) || !isAllowedFrontendOrigin(parsed.origin)) {
      return defaultBase;
    }
    const dirPath = parsed.pathname.replace(/\/[^/]*\.html$/i, '').replace(/\/$/, '');
    return `${parsed.origin}${dirPath}`;
  } catch (_) {
    return defaultBase;
  }
}

function sanitizeReturnBase(candidateUrl) {
  const defaultBase = getDefaultFrontendBase();
  if (!candidateUrl) return defaultBase;

  try {
    const parsed = new URL(String(candidateUrl));
    if (!['http:', 'https:'].includes(parsed.protocol) || !isAllowedFrontendOrigin(parsed.origin)) {
      return defaultBase;
    }
    const cleanPath = parsed.pathname.replace(/\/$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch (_) {
    return defaultBase;
  }
}

module.exports = {
  escapeHtml,
  isAllowedFrontendOrigin,
  resolveFrontendBaseUrl,
  sanitizeReturnBase
};
