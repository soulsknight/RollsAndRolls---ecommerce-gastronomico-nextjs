const { isAllowedFrontendOrigin } = require('../config/urlUtils');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_EXEMPT_PATTERNS = [
  /^\/api\/payments\/mp\/webhook(?:\/[^/]+)?$/,
  /^\/api\/payments\/tbk\/commit(?:\/[^/]+)?$/
];

/**
 * Protección CSRF (AUD-10) para rutas mutantes bajo /api/* con cookies HttpOnly:
 * - Verifica Origin / Referer cuando el navegador los adjunta.
 * - Exige cabecera custom X-Requested-With en peticiones mutantes que porten cookie de sesión.
 */
function csrfProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const reqPath = String(req.originalUrl || req.url || '').split('?')[0];
  if (CSRF_EXEMPT_PATTERNS.some((pattern) => pattern.test(reqPath))) {
    return next();
  }

  const originHeader = req.headers.origin;
  if (originHeader) {
    if (!isAllowedFrontendOrigin(originHeader)) {
      return res.status(403).json({
        error: 'Solicitud bloqueada por política de origen (CSRF).'
      });
    }
  } else if (req.headers.referer) {
    try {
      const refOrigin = new URL(req.headers.referer).origin;
      if (!isAllowedFrontendOrigin(refOrigin)) {
        return res.status(403).json({
          error: 'Solicitud bloqueada por política Referer (CSRF).'
        });
      }
    } catch (_) {
      return res.status(403).json({
        error: 'Cabecera Referer inválida.'
      });
    }
  }

  const hasSessionCookie = Boolean(req.cookies && req.cookies.sushi_session);
  if (hasSessionCookie) {
    const requestedWith = String(req.headers['x-requested-with'] || '').trim();
    if (!requestedWith) {
      return res.status(403).json({
        error: 'Solicitud bloqueada por protección CSRF.'
      });
    }
  }

  return next();
}

module.exports = { csrfProtection };
