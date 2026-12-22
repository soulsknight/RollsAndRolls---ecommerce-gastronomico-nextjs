// Gestión centralizada del secreto JWT/HMAC (AUD-04).
// En producción NO existe secreto de respaldo: si falta o es débil, el proceso aborta al arrancar.

const DEV_FALLBACK_SECRET = 'sushi1010_dev_fallback_secret_change_in_production_64_chars';
const MIN_SECRET_LENGTH = 32;
const PLACEHOLDER_PATTERN = /(genera_una|cambia|change_in|change_me|changeme|placeholder|fallback|tu_secreto|your_secret|secret_here|example)/i;

function isProduction() {
  return process.env.NODE_ENV === 'production';
}

/** Devuelve un motivo de rechazo si el secreto no es seguro, o null si es válido. */
function getSecretWeakness(secret) {
  if (!secret) return 'JWT_SECRET no está definido';
  if (secret.length < MIN_SECRET_LENGTH) {
    return `JWT_SECRET debe tener al menos ${MIN_SECRET_LENGTH} caracteres`;
  }
  if (secret === DEV_FALLBACK_SECRET || PLACEHOLDER_PATTERN.test(secret)) {
    return 'JWT_SECRET parece un valor de ejemplo/placeholder';
  }
  return null;
}

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (isProduction()) {
    const weakness = getSecretWeakness(secret);
    if (weakness) throw new Error(`[seguridad] ${weakness}. Configura un secreto aleatorio real.`);
    return secret;
  }
  return secret || DEV_FALLBACK_SECRET;
}

function isMpAccessTokenConfigured() {
  const token = (process.env.MP_ACCESS_TOKEN || '').trim();
  return Boolean(
    token &&
      !token.startsWith('APP_USR-...') &&
      !token.includes('tu_access_token') &&
      token.length > 20
  );
}

/** Se invoca al arranque: en producción aborta el proceso si el secreto es inválido. */
function assertProductionSecrets() {
  if (!isProduction()) return;
  const weakness = getSecretWeakness(process.env.JWT_SECRET);
  if (weakness) {
    console.error(`[seguridad] ${weakness}. Abortando arranque en producción.`);
    console.error('Genera uno con: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"');
    process.exit(1);
  }

  // AUD-13: si Mercado Pago está activo en producción, MP_WEBHOOK_SECRET es obligatorio para verificar firma HMAC.
  if (isMpAccessTokenConfigured()) {
    const webhookSecret = (process.env.MP_WEBHOOK_SECRET || '').trim();
    const webhookWeak =
      !webhookSecret ||
      webhookSecret.length < 16 ||
      webhookSecret.startsWith('tu_webhook_secret') ||
      PLACEHOLDER_PATTERN.test(webhookSecret);
    if (webhookWeak) {
      console.error(
        '[seguridad] MP_WEBHOOK_SECRET es obligatorio (mín. 16 caracteres reales) cuando MP_ACCESS_TOKEN está configurado en producción. Abortando arranque.'
      );
      process.exit(1);
    }
  }
}

module.exports = { getJwtSecret, assertProductionSecrets, getSecretWeakness };
