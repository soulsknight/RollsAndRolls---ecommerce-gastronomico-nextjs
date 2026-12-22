import type { NextFunction, Request, Response } from 'express';
import { createRateLimitStore, type RateLimitStore } from './rateLimitStore';

export interface CreateRateLimiterOptions {
  windowMs?: number;
  max?: number;
  maxBuckets?: number;
  store?: RateLimitStore;
  keyGenerator?: (req: Request) => string | string[];
  message?: string;
}

function resolveTenantScope(req: Request): string {
  return req.tenantId || req.tenant?.id || 'global';
}

function normalizeEmailFromBody(req: Request): string {
  const body = req.body as Record<string, unknown> | undefined;
  return String(body?.email || '')
    .trim()
    .toLowerCase();
}

/**
 * Limitador de tasa por ventana fija respaldado por `RateLimitStore` pluggable
 * (memoria por defecto, interfaz lista para Redis/Upstash).
 */
export function createRateLimiter({
  windowMs = 10 * 60 * 1000,
  max = 3,
  maxBuckets = 10_000,
  store,
  keyGenerator = (req) => [`ip:${req.ip || 'unknown'}`],
  message = 'Demasiadas solicitudes. Por favor espera unos minutos antes de reintentar.'
}: CreateRateLimiterOptions = {}) {
  const activeStore =
    store ??
    createRateLimitStore({
      maxBuckets,
      cleanupIntervalMs: Math.min(windowMs, 5 * 60 * 1000)
    });

  return async function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const now = Date.now();
      const rawKeys = keyGenerator(req);
      const keys = (Array.isArray(rawKeys) ? rawKeys : [rawKeys]).filter(Boolean);
      if (keys.length === 0) {
        keys.push(`ip:${req.ip || 'unknown'}`);
      }

      let worstRemaining = max;
      let maxRetrySeconds = 0;
      let blocked = false;

      for (const key of keys) {
        const entry = await activeStore.increment(key, windowMs);
        if (entry.count > max) {
          blocked = true;
          const retrySecs = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
          if (retrySecs > maxRetrySeconds) {
            maxRetrySeconds = retrySecs;
          }
          worstRemaining = 0;
        } else {
          const remaining = Math.max(0, max - entry.count);
          if (remaining < worstRemaining) {
            worstRemaining = remaining;
          }
        }
      }

      res.setHeader('X-RateLimit-Limit', String(max));
      res.setHeader('X-RateLimit-Remaining', String(blocked ? 0 : worstRemaining));

      if (blocked) {
        res.setHeader('Retry-After', String(maxRetrySeconds));
        res.status(429).json({
          error: message,
          code: 'RATE_LIMIT_EXCEEDED',
          retryAfterSeconds: maxRetrySeconds
        });
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

// Máximo 3 correos de bienvenida/registro cada 10 minutos por tenant + IP o por correo destino
export const welcomeEmailRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 3,
  keyGenerator: (req) => {
    const scope = resolveTenantScope(req);
    const email = normalizeEmailFromBody(req);
    const list = [`reg:${scope}:ip:${req.ip || 'unknown'}`];
    if (email) list.push(`reg:${scope}:email:${email}`);
    return list;
  },
  message: 'Por seguridad solo puedes solicitar hasta 3 registros/correos de bienvenida cada 10 minutos.'
});

// Máximo 3 reenvíos de verificación cada 10 minutos por tenant + IP o cuenta autenticada
export const resendVerificationRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 3,
  keyGenerator: (req) => {
    const scope = resolveTenantScope(req);
    const list = [`verify:${scope}:ip:${req.ip || 'unknown'}`];
    if (req.user?.id) list.push(`verify:${scope}:user:${req.user.id}`);
    return list;
  },
  message: 'Alcanzaste el límite de 3 correos de verificación cada 10 minutos. Espera unos instantes.'
});

// Protección contra fuerza bruta en login por contraseña
export const authLoginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => {
    const scope = resolveTenantScope(req);
    const email = normalizeEmailFromBody(req);
    const list = [`login:${scope}:ip:${req.ip || 'unknown'}`];
    if (email) list.push(`login:${scope}:email:${email}`);
    return list;
  },
  message: 'Demasiados intentos de inicio de sesión. Intenta nuevamente en 15 minutos.'
});

// Límite estricto para "Olvidé mi contraseña" en admin-login (3 solicitudes cada 15 min)
export const forgotPasswordRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 3,
  keyGenerator: (req) => {
    const scope = resolveTenantScope(req);
    const email = normalizeEmailFromBody(req);
    const list = [`forgot:${scope}:ip:${req.ip || 'unknown'}`];
    if (email) list.push(`forgot:${scope}:email:${email}`);
    return list;
  },
  message: 'Demasiadas solicitudes de recuperación de contraseña. Intenta nuevamente en 15 minutos.'
});

// Límite para consumo de token de restablecimiento de contraseña
export const resetPasswordRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => [`reset:${resolveTenantScope(req)}:ip:${req.ip || 'unknown'}`],
  message: 'Demasiados intentos de restablecimiento de contraseña. Intenta nuevamente en 15 minutos.'
});

// Límite para cambio de contraseña autenticado desde el panel admin
export const changePasswordRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => {
    const scope = resolveTenantScope(req);
    const list = [`chgpass:${scope}:ip:${req.ip || 'unknown'}`];
    if (req.user?.id) list.push(`chgpass:${scope}:user:${req.user.id}`);
    return list;
  },
  message: 'Demasiados intentos de cambio de contraseña. Intenta nuevamente en unos minutos.'
});

// Límite para acciones administrativas que envían correos (reenvíos y pruebas)
export const adminEmailActionLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => [`adm_email:${resolveTenantScope(req)}:${req.user?.id || req.ip || 'unknown'}`],
  message: 'Has alcanzado el límite de 5 envíos manuales de correo cada 10 minutos.'
});

// Límite para creación de checkout público contra spam de órdenes
export const checkoutRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 15,
  keyGenerator: (req) => [`checkout:${resolveTenantScope(req)}:ip:${req.ip || 'unknown'}`],
  message: 'Demasiados intentos de checkout en poco tiempo. Espera unos minutos antes de reintentar.'
});

// Límite para acciones sensibles de derechos ARSOP (exportación y eliminación de cuenta)
export const privacyActionLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => [`privacy:${resolveTenantScope(req)}:${req.user?.id || req.ip || 'unknown'}`],
  message: 'Has realizado varias solicitudes de privacidad seguidas. Espera unos minutos antes de reintentar.'
});

// AUD-26: Rate limit para validación pública de cupones (anti fuerza bruta de códigos)
export const couponValidateRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 15,
  keyGenerator: (req) => {
    const scope = resolveTenantScope(req);
    const list = [`coupon_val:${scope}:ip:${req.ip || 'unknown'}`];
    if (req.user?.id) list.push(`coupon_val:${scope}:user:${req.user.id}`);
    return list;
  },
  message: 'Demasiados intentos validando cupones. Espera unos minutos antes de reintentar.'
});

// AUD-26: Rate limit para canje de cupones en cuenta de usuario
export const couponRedeemRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 15,
  keyGenerator: (req) => [`coupon_redeem:${resolveTenantScope(req)}:${req.user?.id || req.ip || 'unknown'}`],
  message: 'Demasiados intentos canjeando cupones. Espera unos minutos antes de reintentar.'
});

// AUD-26: Rate limit para formulario público de soporte (anti spam)
export const supportTicketRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => {
    const scope = resolveTenantScope(req);
    const email = normalizeEmailFromBody(req);
    const list = [`support:${scope}:ip:${req.ip || 'unknown'}`];
    if (email) list.push(`support:${scope}:email:${email}`);
    return list;
  },
  message: 'Has enviado varias solicitudes de soporte seguidas. Espera unos minutos antes de reintentar.'
});

// AUD-26: Rate limit para cotización de delivery (protege cuota de Google Routes API)
export const deliveryQuoteRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 30,
  keyGenerator: (req) => [`delivery_quote:${resolveTenantScope(req)}:ip:${req.ip || 'unknown'}`],
  message: 'Demasiadas cotizaciones de envío en poco tiempo. Espera unos instantes.'
});

// AUD-26: Rate limit para confirmación de retorno de Mercado Pago
export const paymentConfirmReturnRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => {
    const scope = resolveTenantScope(req);
    const body = req.body as Record<string, unknown> | undefined;
    const orderId = String(body?.orderId || '').trim();
    const list = [`mp_confirm:${scope}:ip:${req.ip || 'unknown'}`];
    if (orderId) list.push(`mp_confirm:${scope}:order:${orderId}`);
    return list;
  },
  message: 'Demasiadas consultas de confirmación de pago. Espera unos segundos.'
});

// Módulo 4: Rate limit para subida autenticada de imágenes hacia Storage/CDN
export const mediaUploadRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 30,
  keyGenerator: (req) => [`media_upload:${resolveTenantScope(req)}:${req.user?.id || req.ip || 'unknown'}`],
  message: 'Demasiadas subidas de archivos en poco tiempo. Espera unos minutos antes de reintentar.'
});
