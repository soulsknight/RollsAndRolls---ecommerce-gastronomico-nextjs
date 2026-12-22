import { spawnSync } from 'node:child_process';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import {
  EXIT_DATABASE,
  EXIT_INVALID_OR_CONFLICT,
  EXIT_OK,
  parseCliInput,
  type CliIo
} from './provisioning.cli';
import {
  ProvisioningConflictError,
  ProvisioningValidationError,
  parseProvisionInput,
  provisionTenant,
  type ProvisionTenantOptions,
  type ProvisionTenantResult
} from './provisioning.service';

export const INSTALL_HELP_TEXT = `Uso: npm run install:dedicated -- [opciones]

Instala una instancia dedicada: verifica conexión, ejecuta migraciones (prisma migrate deploy)
y aprovisiona el tenant único (Tenant, dominio, ajustes, primera sucursal y TENANT_ADMIN).
Cada opción también puede darse como variable PROVISION_<NOMBRE> (los flags tienen prioridad).

  --slug --name [--legal-name] [--rut] [--plan BASE|PRO] [--domain]
  --admin-email --admin-first-name [--admin-last-name]
  --branch-name --branch-address --branch-commune --branch-phone --branch-whatsapp
  [--branch-maps-url] [--branch-schedule]
  --dry-run                Valida conexión, entrada y estado de la base sin aplicar migraciones ni escribir
  --help, -h               Muestra esta ayuda

Códigos de salida:
  0  Instalación completada (o tenant ya existente idéntico / dry-run válido)
  1  Argumentos inválidos, conflicto de datos o base con más de un tenant
  2  Error de conexión, migración o base de datos`;

/** Devuelve solo host[:puerto]/base sin usuario, contraseña ni parámetros. */
export function describeDatabaseTarget(rawUrl: string | undefined): string {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '(no configurada)';
  try {
    const parsed = new URL(clean);
    const dbName = parsed.pathname.replace(/^\/+/, '') || 'postgres';
    const portPart = parsed.port ? `:${parsed.port}` : '';
    return `${parsed.hostname}${portPart}/${dbName}`;
  } catch {
    return '(DATABASE_URL con formato inválido)';
  }
}

export const M1_LEGACY_PLACEHOLDER_TENANT_ID = 'tenant-1010-sushi';
export const M1_LEGACY_PLACEHOLDER_SLUG = '1010-sushi';

export interface InstallDedicatedDb {
  $queryRaw: PrismaClient['$queryRaw'];
  tenant: {
    count: () => Promise<number>;
    findUnique: PrismaClient['tenant']['findUnique'];
    delete: PrismaClient['tenant']['delete'];
  };
}

/**
 * La migración histórica M1 inserta `tenant-1010-sushi` incluso en bases vírgenes (sin datos).
 * Esta función solo reconoce ese registro cuando está completamente vacío (0 usuarios, sucursales,
 * productos, categorías y pedidos) para limpiarlo de forma segura en instalaciones nuevas.
 */
async function isEmptyLegacyM1Placeholder(db: InstallDedicatedDb, requestedSlug: string): Promise<boolean> {
  if (requestedSlug === M1_LEGACY_PLACEHOLDER_SLUG) return false;
  const legacy = (await db.tenant.findUnique({
    where: { id: M1_LEGACY_PLACEHOLDER_TENANT_ID },
    select: {
      id: true,
      slug: true,
      _count: {
        select: {
          users: true,
          branches: true,
          products: true,
          categories: true,
          orders: true
        }
      }
    }
  })) as {
    id: string;
    slug: string;
    _count: { users: number; branches: number; products: number; categories: number; orders: number };
  } | null;

  if (!legacy || legacy.slug !== M1_LEGACY_PLACEHOLDER_SLUG) return false;
  const c = legacy._count;
  return c.users === 0 && c.branches === 0 && c.products === 0 && c.categories === 0 && c.orders === 0;
}

export interface InstallDedicatedDeps {
  io?: CliIo;
  prismaClient?: InstallDedicatedDb | null;
  migrateDeploy?: (env: NodeJS.ProcessEnv) => Promise<void>;
  provision?: (input: unknown, options?: ProvisionTenantOptions) => Promise<ProvisionTenantResult>;
}

function getDefaultBasePrisma(): PrismaClient | null {
  const db = require('../../config/db') as { basePrisma?: PrismaClient | null };
  return db.basePrisma ?? null;
}

export async function defaultRunMigrateDeploy(env: NodeJS.ProcessEnv): Promise<void> {
  const backendRoot = path.resolve(__dirname, '../../..');
  const prismaBin = path.join(backendRoot, 'node_modules', '.bin', 'prisma');
  const result = spawnSync(prismaBin, ['migrate', 'deploy'], {
    cwd: backendRoot,
    env,
    encoding: 'utf8'
  });

  if (result.error) {
    throw new Error(`No se pudo ejecutar prisma migrate deploy: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(-4)
      .join(' | ');
    throw new Error(`prisma migrate deploy falló (código ${result.status}): ${detail || 'sin detalle'}`);
  }
}

function isMissingTableError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return code === 'P2021' || code === 'P2022';
}

export async function runInstallDedicatedCli(
  argv: string[],
  env: NodeJS.ProcessEnv,
  deps: InstallDedicatedDeps = {}
): Promise<number> {
  const io: CliIo = deps.io ?? { out: console.log, err: console.error };
  const dryRun = argv.includes('--dry-run');
  const forwardedArgv = argv.filter((arg) => arg !== '--dry-run');

  let parsed;
  try {
    parsed = parseCliInput(forwardedArgv, env);
  } catch (err) {
    io.err(`Error en los argumentos: ${(err as Error).message}`);
    io.err(INSTALL_HELP_TEXT);
    return EXIT_INVALID_OR_CONFLICT;
  }

  if (parsed.help) {
    io.out(INSTALL_HELP_TEXT);
    return EXIT_OK;
  }

  if (parsed.resetAdminPassword) {
    io.err(
      'El flag --reset-admin-password no se combina con install:dedicated. Use: npm run provision:tenant -- --reset-admin-password'
    );
    return EXIT_INVALID_OR_CONFLICT;
  }

  // 1. Validación estricta de entrada antes de tocar la base.
  let data;
  try {
    data = parseProvisionInput(parsed.input);
  } catch (err) {
    if (err instanceof ProvisioningValidationError) {
      io.err(err.message);
      return EXIT_INVALID_OR_CONFLICT;
    }
    throw err;
  }

  // 2. Verificar DATABASE_URL y mostrar destino sin credenciales.
  if (!String(env.DATABASE_URL || '').trim()) {
    io.err('DATABASE_URL no está configurada. Defínala en backend/.env o en el entorno.');
    return EXIT_DATABASE;
  }
  const db = deps.prismaClient !== undefined ? deps.prismaClient : getDefaultBasePrisma();
  if (!db) {
    io.err('No hay cliente de base de datos disponible. Revise DATABASE_URL.');
    return EXIT_DATABASE;
  }

  io.out(`Destino de base de datos: ${describeDatabaseTarget(env.DATABASE_URL)}`);
  if (dryRun) {
    io.out('Modo --dry-run activo: no se aplicarán migraciones ni se escribirá en la base.');
  }

  // 3. Verificar conectividad real.
  try {
    await db.$queryRaw`SELECT 1`;
    io.out('Conexión a PostgreSQL verificada.');
  } catch (err) {
    io.err(`No se pudo conectar a PostgreSQL: ${(err as Error).message.split('\n').pop()}`);
    return EXIT_DATABASE;
  }

  // 4. Comprobar estado del esquema y límite de 1 tenant para modo dedicado.
  let schemaMissing = false;
  let tenantCount = 0;
  try {
    tenantCount = await db.tenant.count();
  } catch (err) {
    if (isMissingTableError(err)) {
      schemaMissing = true;
    } else {
      io.err(`Error al consultar tenants existentes: ${(err as Error).message.split('\n').pop()}`);
      return EXIT_DATABASE;
    }
  }

  if (!schemaMissing && tenantCount > 1) {
    io.err(
      `La base de datos ya tiene ${tenantCount} tenants. Una instalación dedicada exige una base exclusiva con a lo sumo 1 tenant.`
    );
    return EXIT_INVALID_OR_CONFLICT;
  }

  if (!data.domain) {
    io.err(
      'ADVERTENCIA: no se indicó --domain. Sin un dominio registrado, el login con Google y las URLs de retorno de pago fallarán.'
    );
  }

  // 5. En --dry-run, reportar diagnóstico sin escribir.
  if (dryRun) {
    if (schemaMissing) {
      io.out(
        'Estado del esquema: tablas aún no creadas (en ejecución real correrá `prisma migrate deploy`).'
      );
      io.out(`Acción prevista: crear tenant "${data.slug}" (plan ${data.plan}).`);
      io.out('[dry-run] Validación completada sin cambios en la base de datos.');
      return EXIT_OK;
    }

    if (tenantCount === 1) {
      if (await isEmptyLegacyM1Placeholder(db, data.slug)) {
        io.out(
          `Estado del esquema: listo (solo registro vacío residual de migración inicial; se limpiará antes de crear "${data.slug}").`
        );
        io.out(`Acción prevista: crear tenant "${data.slug}" (plan ${data.plan}).`);
        io.out('[dry-run] Validación completada sin cambios en la base de datos.');
        return EXIT_OK;
      }

      const existing = await db.tenant.findUnique({
        where: { slug: data.slug },
        select: { id: true, planCode: true }
      });
      if (!existing) {
        io.err(
          `La base ya contiene otro tenant distinto de "${data.slug}". Una instalación dedicada solo admite un tenant.`
        );
        return EXIT_INVALID_OR_CONFLICT;
      }
      if (existing.planCode !== data.plan) {
        io.err(
          `El tenant "${data.slug}" ya existe con plan ${existing.planCode} (solicitado ${data.plan}). No se sobrescribe.`
        );
        return EXIT_INVALID_OR_CONFLICT;
      }
      io.out(`Acción prevista: el tenant "${data.slug}" ya existe; no se crearían duplicados.`);
      io.out('[dry-run] Validación completada sin cambios en la base de datos.');
      return EXIT_OK;
    }

    io.out(
      `Estado del esquema: listo (0 tenants). Acción prevista: crear tenant "${data.slug}" (plan ${data.plan}).`
    );
    io.out('[dry-run] Validación completada sin cambios en la base de datos.');
    return EXIT_OK;
  }

  // 6. Aplicar migraciones pendientes.
  const migrateDeploy = deps.migrateDeploy ?? defaultRunMigrateDeploy;
  try {
    io.out('Aplicando migraciones (prisma migrate deploy)...');
    await migrateDeploy(env);
    io.out('Migraciones aplicadas.');
  } catch (err) {
    io.err(`Error al aplicar migraciones: ${(err as Error).message}`);
    return EXIT_DATABASE;
  }

  // Reconfirmar límite de 1 tenant después de migrar (si antes no existían las tablas).
  try {
    const countAfter = await db.tenant.count();
    if (countAfter > 1) {
      io.err(
        `La base de datos tiene ${countAfter} tenants. Una instalación dedicada exige una base exclusiva con a lo sumo 1 tenant.`
      );
      return EXIT_INVALID_OR_CONFLICT;
    }
    if (countAfter === 1) {
      if (await isEmptyLegacyM1Placeholder(db, data.slug)) {
        await db.tenant.delete({ where: { id: M1_LEGACY_PLACEHOLDER_TENANT_ID } });
        io.out('Registro vacío residual de migración inicial eliminado.');
      } else {
        const same = await db.tenant.findUnique({ where: { slug: data.slug }, select: { id: true } });
        if (!same) {
          io.err(
            `La base ya contiene otro tenant distinto de "${data.slug}". Una instalación dedicada solo admite un tenant.`
          );
          return EXIT_INVALID_OR_CONFLICT;
        }
      }
    }
  } catch (err) {
    io.err(`Error al verificar tenants tras migrar: ${(err as Error).message.split('\n').pop()}`);
    return EXIT_DATABASE;
  }

  // 7. Aprovisionar el tenant reutilizando provisionTenant().
  const provision = deps.provision ?? provisionTenant;
  try {
    const result = await provision(parsed.input, {
      source: 'install:dedicated',
      ...(deps.prismaClient ? { prismaClient: deps.prismaClient as PrismaClient } : {})
    });

    if (!result.created) {
      io.out(`El tenant "${result.slug}" ya existía con los mismos datos. No se realizaron cambios.`);
      io.out(
        'La contraseña temporal original no se vuelve a mostrar (use provision:tenant -- --reset-admin-password si se perdió).'
      );
    } else {
      io.out(`Instalación dedicada completada para "${result.slug}".`);
      io.out(`  tenantId:  ${result.tenantId}`);
      io.out(`  branchId:  ${result.branchId}`);
      io.out(`  adminId:   ${result.adminUserId}`);
      io.out('  Contraseña temporal (se muestra UNA sola vez; se exigirá cambiarla al ingresar):');
      io.out(`  ${result.temporaryPassword}`);
    }

    io.out('Variables requeridas para arrancar el backend en modo dedicado:');
    io.out('  DEPLOYMENT_MODE=dedicated');
    io.out(`  DEFAULT_TENANT_SLUG=${result.slug}`);
    return EXIT_OK;
  } catch (err) {
    if (err instanceof ProvisioningValidationError || err instanceof ProvisioningConflictError) {
      io.err(err.message);
      return EXIT_INVALID_OR_CONFLICT;
    }
    io.err(`Error durante el aprovisionamiento: ${(err as Error).message.split('\n').pop()}`);
    return EXIT_DATABASE;
  }
}
