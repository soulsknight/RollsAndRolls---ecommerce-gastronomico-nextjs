const { PrismaClient } = require('@prisma/client');
const { createContextAwareTenantPrisma, getCurrentTenantId } = require('./tenantPrisma');

let basePrisma = null;
let prisma = null;
let dbConnected = false;

/**
 * AUD-05: agrega límites de pool/timeouts a DATABASE_URL si no vienen definidos
 * (evita agotar conexiones en Railway + Supabase/PgBouncer). No modifica el .env.
 */
function withPoolParams(rawUrl) {
  try {
    const url = new URL(rawUrl);
    const defaults = { connection_limit: '10', pool_timeout: '15', connect_timeout: '10' };
    for (const [key, value] of Object.entries(defaults)) {
      if (!url.searchParams.has(key)) url.searchParams.set(key, value);
    }
    return url.toString();
  } catch (_) {
    return rawUrl;
  }
}

try {
  if (process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('postgresql://...')) {
    basePrisma = new PrismaClient({
      datasources: { db: { url: withPoolParams(process.env.DATABASE_URL) } }
    });
    prisma = createContextAwareTenantPrisma(basePrisma);
  }
} catch (err) {
  console.error('[DB] Error inicializando PrismaClient:', err.message);
}

async function checkDatabaseConnection() {
  if (!basePrisma) {
    dbConnected = false;
    return false;
  }
  try {
    await basePrisma.$queryRaw`SELECT 1`;
    dbConnected = true;
    return true;
  } catch (err) {
    console.warn('[DB] PostgreSQL no disponible actualmente:', err.message);
    dbConnected = false;
    return false;
  }
}

/**
 * Módulo 0: PostgreSQL es obligatorio en todos los entornos (dev, tests y producción).
 * Reintenta con backoff exponencial y aborta si DATABASE_URL falta o no hay conexión.
 */
async function connectDatabaseOrExit({
  attempts = process.env.NODE_ENV === 'production' ? 5 : 3,
  baseDelayMs = 1000
} = {}) {
  if (!basePrisma) {
    console.error(
      '[DB] DATABASE_URL no está configurada o es inválida. Configura PostgreSQL local o Supabase en backend/.env. Abortando arranque.'
    );
    process.exit(1);
  }

  for (let i = 1; i <= attempts; i += 1) {
    if (await checkDatabaseConnection()) return true;
    if (i < attempts) {
      const delay = baseDelayMs * 2 ** (i - 1);
      console.warn(`[DB] Reintento ${i}/${attempts - 1} en ${delay} ms...`);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  console.error(
    '[DB] No se pudo conectar a PostgreSQL tras los reintentos configurados. Verifica DATABASE_URL y que el servidor PostgreSQL esté activo. Abortando arranque.'
  );
  process.exit(1);
}

function isDbConnected() {
  return dbConnected && basePrisma !== null;
}

async function logAuditAction({ tenantId = null, userId, branchId = null, action, details }) {
  const activeTenantId = tenantId || getCurrentTenantId();
  if (!activeTenantId || !userId || !action || !prisma) return;
  try {
    await prisma.auditLog.create({
      data: {
        tenantId: activeTenantId,
        userId,
        branchId: branchId || null,
        action: String(action),
        details: String(details || '')
      }
    });
  } catch (err) {
    console.warn('No se pudo registrar AuditLog:', err.message);
  }
}

module.exports = {
  prisma,
  basePrisma,
  checkDatabaseConnection,
  connectDatabaseOrExit,
  connectDatabaseOrExitInProduction: connectDatabaseOrExit,
  withPoolParams,
  isDbConnected,
  logAuditAction
};
