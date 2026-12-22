/**
 * M8.2: modo de despliegue.
 *  - shared    (por defecto): SaaS multi-tenant, el tenant se resuelve por dominio.
 *  - dedicated: instalación con UN solo tenant (DEFAULT_TENANT_SLUG), sin backoffice de plataforma.
 *
 * Los getters leen process.env en cada llamada (no al cargar el módulo) para que el modo sea
 * testeable. La validación estricta ocurre UNA vez al arrancar (runStartupChecks), no por petición.
 */
export type DeploymentMode = 'shared' | 'dedicated';

export const DEDICATED_ALLOWED_TENANT_STATUSES: readonly string[] = ['ACTIVE', 'TRIAL'];

const SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const COOKIE_DOMAIN_REGEX = /^\.?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** Lenient: un valor inválido se trata como `shared`; el arranque ya abortó antes si era inválido. */
export function getDeploymentMode(env: NodeJS.ProcessEnv = process.env): DeploymentMode {
  return String(env.DEPLOYMENT_MODE || '')
    .trim()
    .toLowerCase() === 'dedicated'
    ? 'dedicated'
    : 'shared';
}

export function isDedicated(env: NodeJS.ProcessEnv = process.env): boolean {
  return getDeploymentMode(env) === 'dedicated';
}

export function getDefaultTenantSlug(env: NodeJS.ProcessEnv = process.env): string {
  return String(env.DEFAULT_TENANT_SLUG || '')
    .trim()
    .toLowerCase();
}

/** Atributo Domain opcional de la cookie de sesión (por ejemplo ".cliente.cl"). */
export function getCookieDomain(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const raw = String(env.COOKIE_DOMAIN || '')
    .trim()
    .toLowerCase();
  return raw || undefined;
}

function hostOf(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Validación pura de variables de entorno. Devuelve la lista de errores (vacía si todo está bien). */
export function validateDeploymentEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const errors: string[] = [];
  const rawMode = String(env.DEPLOYMENT_MODE || '')
    .trim()
    .toLowerCase();

  if (rawMode && rawMode !== 'shared' && rawMode !== 'dedicated') {
    errors.push(`DEPLOYMENT_MODE="${env.DEPLOYMENT_MODE}" no es válido. Use "shared" o "dedicated".`);
    return errors;
  }

  const cookieDomain = getCookieDomain(env);
  if (cookieDomain && !COOKIE_DOMAIN_REGEX.test(cookieDomain)) {
    errors.push(`COOKIE_DOMAIN="${env.COOKIE_DOMAIN}" no es un dominio válido (ejemplo: .cliente.cl).`);
  }

  if (getDeploymentMode(env) !== 'dedicated') {
    return errors;
  }

  const slug = getDefaultTenantSlug(env);
  if (!slug) {
    errors.push(
      'DEPLOYMENT_MODE=dedicated requiere DEFAULT_TENANT_SLUG (el slug del tenant único de la instalación).'
    );
  } else if (!SLUG_REGEX.test(slug)) {
    errors.push(`DEFAULT_TENANT_SLUG="${slug}" no es un slug válido (minúsculas, números y guiones).`);
  }

  const hosts: string[] = [];
  for (const name of ['FRONTEND_URL', 'BACKEND_URL'] as const) {
    const value = String(env[name] || '').trim();
    const host = value ? hostOf(value) : null;
    if (!value || !host || !/^https?:\/\//i.test(value)) {
      errors.push(
        `${name} es obligatoria en modo dedicado y debe ser una URL con esquema (http:// o https://).`
      );
    } else {
      hosts.push(host);
    }
  }

  const allowed = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  for (const entry of allowed) {
    if (entry.includes('*')) {
      errors.push(`ALLOWED_ORIGINS no admite comodines: "${entry}".`);
    } else if (!/^https?:\/\/[^/\s]+$/i.test(entry)) {
      errors.push(
        `ALLOWED_ORIGINS exige orígenes exactos con esquema (https://dominio), sin ruta: "${entry}".`
      );
    }
  }

  if (cookieDomain && COOKIE_DOMAIN_REGEX.test(cookieDomain) && hosts.length === 2) {
    const bare = cookieDomain.replace(/^\./, '');
    for (const host of hosts) {
      if (host !== bare && !host.endsWith(`.${bare}`)) {
        errors.push(
          `COOKIE_DOMAIN="${cookieDomain}" no es sufijo del host "${host}" (FRONTEND_URL/BACKEND_URL).`
        );
      }
    }
  }

  return errors;
}

/** Subconjunto de PrismaClient que necesita la validación de arranque (facilita testearla). */
export interface StartupDb {
  tenant: {
    count(): Promise<number>;
    findUnique(args: { where: { slug: string }; select: { id: true; status: true } }): Promise<{
      id: string;
      status: string;
    } | null>;
  };
  user: {
    count(args: { where: { role: 'PLATFORM_ADMIN' } }): Promise<number>;
  };
}

export interface StartupCheckResult {
  errors: string[];
  warnings: string[];
}

/**
 * Validación al arrancar. En `shared` solo valida variables. En `dedicated` además comprueba la base:
 * tenant único existente y habilitado, y avisa si hay PLATFORM_ADMIN (síntoma de base no aprovisionada con M8.1).
 */
export async function runStartupChecks(
  db: StartupDb | null,
  env: NodeJS.ProcessEnv = process.env
): Promise<StartupCheckResult> {
  const errors = validateDeploymentEnv(env);
  const warnings: string[] = [];

  if (errors.length > 0 || getDeploymentMode(env) !== 'dedicated') {
    return { errors, warnings };
  }
  if (!db) {
    return { errors: ['No hay conexión a la base de datos para validar el modo dedicado.'], warnings };
  }

  const slug = getDefaultTenantSlug(env);
  const total = await db.tenant.count();
  if (total > 1) {
    errors.push(
      `La base tiene ${total} tenants, pero el modo dedicado exige exactamente uno. Use una base exclusiva o DEPLOYMENT_MODE=shared.`
    );
    return { errors, warnings };
  }

  const tenant = await db.tenant.findUnique({ where: { slug }, select: { id: true, status: true } });
  if (!tenant) {
    errors.push(
      `El tenant "${slug}" no existe en la base. Aprovisiónelo con: npm run provision:tenant (tras npx prisma migrate deploy).`
    );
    return { errors, warnings };
  }
  if (!DEDICATED_ALLOWED_TENANT_STATUSES.includes(tenant.status)) {
    errors.push(
      `El tenant "${slug}" está en estado ${tenant.status}; debe estar ACTIVE o TRIAL para arrancar.`
    );
  }

  const platformAdmins = await db.user.count({ where: { role: 'PLATFORM_ADMIN' } });
  if (platformAdmins > 0) {
    warnings.push(
      `Hay ${platformAdmins} usuario(s) PLATFORM_ADMIN en la base. En modo dedicado serán rechazados; la base probablemente no se aprovisionó con provision:tenant.`
    );
  }

  return { errors, warnings };
}
