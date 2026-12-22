function cleanEnvVal(val) {
  return String(val || '')
    .trim()
    .replace(/^['"]|['"]$/g, '');
}

function isPlaceholderValue(val) {
  if (!val) return true;
  const lower = val.toLowerCase();
  return (
    lower.startsWith('tu_turnstile_') ||
    lower.startsWith('0x000000') ||
    lower.includes('placeholder')
  );
}

/**
 * Indica si Cloudflare Turnstile cuenta con Site Key y Secret Key reales en variables de entorno.
 */
function isTurnstileConfigured() {
  const siteKey = cleanEnvVal(process.env.TURNSTILE_SITE_KEY);
  const secretKey = cleanEnvVal(process.env.TURNSTILE_SECRET_KEY);
  return Boolean(
    siteKey &&
    secretKey &&
    !isPlaceholderValue(siteKey) &&
    !isPlaceholderValue(secretKey)
  );
}

/**
 * Expone solo la llave pública al frontend (nunca la Secret Key).
 */
function getPublicTurnstileConfig() {
  const enabled = isTurnstileConfigured();
  return {
    enabled,
    siteKey: enabled ? cleanEnvVal(process.env.TURNSTILE_SITE_KEY) : ''
  };
}

/**
 * Valida el token anti-bot enviado por un formulario público ante Cloudflare Turnstile API.
 * En producción aplica fail-closed si no hay llaves configuradas; en desarrollo avisa por log.
 */
async function verifyTurnstileToken(token, remoteIp = '') {
  const configured = isTurnstileConfigured();
  const isProd = process.env.NODE_ENV === 'production';

  if (!configured) {
    if (isProd) {
      return {
        ok: false,
        error: 'Verificación anti-bot (Turnstile) no configurada en el servidor.'
      };
    }
    console.warn(
      '[SECURITY WARN] Cloudflare Turnstile no configurado en .env; omitiendo validación en entorno de desarrollo.'
    );
    return { ok: true, bypassedInDev: true };
  }

  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    return {
      ok: false,
      error: 'Completa la verificación de seguridad anti-bot antes de continuar.'
    };
  }

  const secret = cleanEnvVal(process.env.TURNSTILE_SECRET_KEY);
  const body = new URLSearchParams({
    secret,
    response: cleanToken
  });
  if (remoteIp) {
    body.set('remoteip', String(remoteIp));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: controller.signal
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      return {
        ok: false,
        errorCodes: Array.isArray(data?.['error-codes']) ? data['error-codes'] : ['verify-failed'],
        error: 'La verificación anti-bot falló o expiró. Recarga el captcha e inténtalo nuevamente.'
      };
    }
    return { ok: true, errorCodes: [] };
  } catch (err) {
    console.error('[SECURITY WARN] Error consultando Cloudflare Turnstile:', err.message);
    return {
      ok: false,
      error: 'No se pudo validar la verificación anti-bot en este momento. Intenta en unos segundos.'
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  isTurnstileConfigured,
  getPublicTurnstileConfig,
  verifyTurnstileToken
};
