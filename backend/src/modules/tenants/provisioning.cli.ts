import { parseArgs } from 'node:util';
import {
  ProvisioningConflictError,
  ProvisioningValidationError,
  provisionTenant,
  resetProvisionedAdminPassword
} from './provisioning.service';

export const EXIT_OK = 0;
export const EXIT_INVALID_OR_CONFLICT = 1;
export const EXIT_DATABASE = 2;

/** flag CLI -> ruta en el contrato de entrada. La variable de entorno es PROVISION_<FLAG_EN_MAYUSCULAS_CON_GUION_BAJO>. */
const FLAG_TO_PATH: Record<string, string[]> = {
  slug: ['slug'],
  name: ['name'],
  'legal-name': ['legalName'],
  rut: ['rut'],
  plan: ['plan'],
  domain: ['domain'],
  'admin-email': ['admin', 'email'],
  'admin-first-name': ['admin', 'firstName'],
  'admin-last-name': ['admin', 'lastName'],
  'branch-name': ['branch', 'name'],
  'branch-address': ['branch', 'address'],
  'branch-commune': ['branch', 'commune'],
  'branch-phone': ['branch', 'phone'],
  'branch-whatsapp': ['branch', 'whatsapp'],
  'branch-maps-url': ['branch', 'mapsUrl'],
  'branch-schedule': ['branch', 'scheduleText']
};

function envNameFor(flag: string): string {
  return `PROVISION_${flag.toUpperCase().replace(/-/g, '_')}`;
}

export interface ParsedCli {
  input: Record<string, unknown>;
  resetAdminPassword: boolean;
  help: boolean;
}

/** Los flags tienen prioridad sobre las variables de entorno. Valores vacíos se ignoran. */
export function parseCliInput(argv: string[], env: NodeJS.ProcessEnv): ParsedCli {
  const options: Record<string, { type: 'string' | 'boolean' }> = {
    'reset-admin-password': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' } as { type: 'boolean' }
  };
  for (const flag of Object.keys(FLAG_TO_PATH)) {
    options[flag] = { type: 'string' };
  }

  const { values } = parseArgs({ args: argv, options, allowPositionals: false, strict: true });

  const input: Record<string, unknown> = {};
  for (const [flag, path] of Object.entries(FLAG_TO_PATH)) {
    const fromFlag = values[flag] as string | undefined;
    const fromEnv = env[envNameFor(flag)];
    const value = (fromFlag !== undefined ? fromFlag : fromEnv)?.trim();
    if (!value) continue;

    let cursor = input;
    for (const key of path.slice(0, -1)) {
      cursor[key] = (cursor[key] as Record<string, unknown> | undefined) ?? {};
      cursor = cursor[key] as Record<string, unknown>;
    }
    cursor[path[path.length - 1] as string] = value;
  }

  return {
    input,
    resetAdminPassword: values['reset-admin-password'] === true,
    help: values.help === true
  };
}

export const HELP_TEXT = `Uso: npm run provision:tenant -- [opciones]

Aprovisiona un tenant (Tenant, dominio, ajustes, primera sucursal y TENANT_ADMIN).
Cada opción también puede darse como variable PROVISION_<NOMBRE> (los flags tienen prioridad).

  --slug --name [--legal-name] [--rut] [--plan BASE|PRO] [--domain]
  --admin-email --admin-first-name [--admin-last-name]
  --branch-name --branch-address --branch-commune --branch-phone --branch-whatsapp
  [--branch-maps-url] [--branch-schedule]
  --reset-admin-password   Regenera la contraseña temporal (requiere --slug y --admin-email;
                           solo si el administrador aún no la cambió)

Requiere migraciones aplicadas: npx prisma migrate deploy
Códigos de salida: 0 ok (o ya existía idéntico), 1 datos inválidos o conflicto, 2 error de base de datos.`;

type Writer = (line: string) => void;

export interface CliIo {
  out: Writer;
  err: Writer;
}

function isDatabaseError(err: unknown): { missingSchema: boolean } | null {
  const code = (err as { code?: string } | null)?.code;
  const name = (err as { name?: string } | null)?.name || '';
  const message = (err as { message?: string } | null)?.message || '';
  if (code === 'P2021' || code === 'P2022') return { missingSchema: true };
  if (
    /^P1\d{3}$/.test(code || '') ||
    name.startsWith('PrismaClient') ||
    message.startsWith('DB_UNAVAILABLE')
  ) {
    return { missingSchema: false };
  }
  return null;
}

export async function runCli(
  argv: string[],
  env: NodeJS.ProcessEnv,
  io: CliIo = { out: console.log, err: console.error }
): Promise<number> {
  let parsed: ParsedCli;
  try {
    parsed = parseCliInput(argv, env);
  } catch (err) {
    io.err(`Error en los argumentos: ${(err as Error).message}`);
    io.err(HELP_TEXT);
    return EXIT_INVALID_OR_CONFLICT;
  }

  if (parsed.help) {
    io.out(HELP_TEXT);
    return EXIT_OK;
  }

  try {
    if (parsed.resetAdminPassword) {
      const admin = (parsed.input.admin as { email?: string } | undefined) ?? {};
      const result = await resetProvisionedAdminPassword(
        { slug: String(parsed.input.slug || ''), email: String(admin.email || '') },
        { source: 'cli' }
      );
      io.out('Contraseña temporal regenerada. Se muestra UNA sola vez:');
      io.out(`  Contraseña temporal: ${result.temporaryPassword}`);
      io.out('Las sesiones previas del administrador fueron invalidadas; deberá cambiarla al ingresar.');
      return EXIT_OK;
    }

    if (!parsed.input.domain) {
      io.err(
        'ADVERTENCIA: no se indicó --domain. Sin un dominio registrado, el login con Google y las URLs de retorno de pago fallarán.'
      );
    }

    const result = await provisionTenant(parsed.input, { source: 'cli' });

    if (!result.created) {
      io.out(`El tenant "${result.slug}" ya existía con los mismos datos. No se realizaron cambios.`);
      io.out(
        'La contraseña temporal original no se vuelve a mostrar (use --reset-admin-password si se perdió).'
      );
      return EXIT_OK;
    }

    io.out(`Tenant "${result.slug}" aprovisionado.`);
    io.out(`  tenantId:  ${result.tenantId}`);
    io.out(`  branchId:  ${result.branchId}`);
    io.out(`  adminId:   ${result.adminUserId}`);
    io.out(`  Contraseña temporal (se muestra UNA sola vez, se exigirá cambiarla al ingresar):`);
    io.out(`  ${result.temporaryPassword}`);
    return EXIT_OK;
  } catch (err) {
    if (err instanceof ProvisioningValidationError) {
      io.err(err.message);
      return EXIT_INVALID_OR_CONFLICT;
    }
    if (err instanceof ProvisioningConflictError) {
      io.err(err.message);
      return EXIT_INVALID_OR_CONFLICT;
    }
    const db = isDatabaseError(err);
    if (db) {
      io.err(
        db.missingSchema
          ? 'La base de datos no tiene las tablas esperadas. Ejecuta `npx prisma migrate deploy` primero.'
          : `Error de base de datos: ${(err as Error).message.split('\n').pop()}`
      );
      return EXIT_DATABASE;
    }
    io.err(`Error inesperado: ${(err as Error).message}`);
    return EXIT_DATABASE;
  }
}
