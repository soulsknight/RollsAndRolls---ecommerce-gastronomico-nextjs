import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  M1_LEGACY_PLACEHOLDER_SLUG,
  M1_LEGACY_PLACEHOLDER_TENANT_ID,
  describeDatabaseTarget,
  runInstallDedicatedCli,
  type InstallDedicatedDb
} from '../installDedicated.cli';
import { ProvisioningConflictError } from '../provisioning.service';

const BASE_ENV: NodeJS.ProcessEnv = {
  DATABASE_URL:
    'postgresql://usuario_secreto:clave_super_secreta@db.cliente.supabase.co:6543/postgres?pgbouncer=true',
  PROVISION_SLUG: 'local-demo',
  PROVISION_NAME: 'Local Demo',
  PROVISION_PLAN: 'BASE',
  PROVISION_DOMAIN: 'localdemo.cl',
  PROVISION_ADMIN_EMAIL: 'dueno@localdemo.cl',
  PROVISION_ADMIN_FIRST_NAME: 'Carlos',
  PROVISION_BRANCH_NAME: 'Casa Matriz',
  PROVISION_BRANCH_ADDRESS: 'Av. Principal 100',
  PROVISION_BRANCH_COMMUNE: 'Rancagua',
  PROVISION_BRANCH_PHONE: '+56 9 1111 1111',
  PROVISION_BRANCH_WHATSAPP: '+56 9 1111 1111'
};

function captureIo() {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      out: (line: string) => out.push(line),
      err: (line: string) => err.push(line)
    }
  };
}

function makeFakeDb(
  opts: {
    pingError?: Error;
    countError?: Error & { code?: string };
    count?: number;
    existingTenant?: Record<string, unknown> | null;
    onDelete?: (args: unknown) => void;
  } = {}
): InstallDedicatedDb {
  return {
    $queryRaw: (async () => {
      if (opts.pingError) throw opts.pingError;
      return [{ '?column?': 1 }];
    }) as unknown as InstallDedicatedDb['$queryRaw'],
    tenant: {
      count: async () => {
        if (opts.countError) throw opts.countError;
        return opts.count ?? 0;
      },
      findUnique: (async (args: { where?: { id?: string; slug?: string } }) => {
        if (!opts.existingTenant) return null;
        if (args?.where?.slug && opts.existingTenant.slug !== args.where.slug) return null;
        return opts.existingTenant;
      }) as unknown as InstallDedicatedDb['tenant']['findUnique'],
      delete: (async (args: unknown) => {
        opts.onDelete?.(args);
        return {};
      }) as unknown as InstallDedicatedDb['tenant']['delete']
    }
  };
}

describe('M9 — install:dedicated CLI', () => {
  test('describeDatabaseTarget muestra solo host:puerto/base y nunca credenciales', () => {
    assert.equal(
      describeDatabaseTarget(
        'postgresql://postgres.abc:mi_clave_123@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true'
      ),
      'aws-0-sa-east-1.pooler.supabase.com:6543/postgres'
    );
    assert.equal(describeDatabaseTarget('postgresql://u:p@localhost/mi_db'), 'localhost/mi_db');
    assert.equal(describeDatabaseTarget(''), '(no configurada)');
  });

  test('--dry-run valida sin ejecutar migraciones ni aprovisionamiento y no filtra credenciales', async () => {
    const cap = captureIo();
    let migrateCalled = false;
    let provisionCalled = false;

    const code = await runInstallDedicatedCli(['--dry-run'], BASE_ENV, {
      io: cap.io,
      prismaClient: makeFakeDb({ count: 0 }),
      migrateDeploy: async () => {
        migrateCalled = true;
      },
      provision: async () => {
        provisionCalled = true;
        throw new Error('no debe llamarse en dry-run');
      }
    });

    assert.equal(code, 0);
    assert.equal(migrateCalled, false);
    assert.equal(provisionCalled, false);
    const fullOutput = [...cap.out, ...cap.err].join('\n');
    assert.match(fullOutput, /db\.cliente\.supabase\.co:6543\/postgres/);
    assert.ok(!fullOutput.includes('usuario_secreto'), 'no debe imprimir usuario');
    assert.ok(!fullOutput.includes('clave_super_secreta'), 'no debe imprimir contraseña');
    assert.match(fullOutput, /dry-run/);
  });

  test('--dry-run soporta base virgen sin tablas (P2021)', async () => {
    const cap = captureIo();
    const p2021 = Object.assign(new Error('table does not exist'), { code: 'P2021' });
    const code = await runInstallDedicatedCli(['--dry-run'], BASE_ENV, {
      io: cap.io,
      prismaClient: makeFakeDb({ countError: p2021 })
    });
    assert.equal(code, 0);
    assert.match(cap.out.join('\n'), /prisma migrate deploy/);
  });

  test('se detiene con código 1 si la base ya tiene más de un tenant', async () => {
    const cap = captureIo();
    let migrateCalled = false;
    const code = await runInstallDedicatedCli([], BASE_ENV, {
      io: cap.io,
      prismaClient: makeFakeDb({ count: 2 }),
      migrateDeploy: async () => {
        migrateCalled = true;
      }
    });
    assert.equal(code, 1);
    assert.equal(migrateCalled, false);
    assert.match(cap.err.join('\n'), /2 tenants/);
  });

  test('rechaza entrada inválida con código 1 antes de tocar la base', async () => {
    const cap = captureIo();
    let pinged = false;
    const code = await runInstallDedicatedCli(['--slug', 'X'], BASE_ENV, {
      io: cap.io,
      prismaClient: {
        $queryRaw: (async () => {
          pinged = true;
        }) as unknown as InstallDedicatedDb['$queryRaw'],
        tenant: makeFakeDb().tenant
      }
    });
    assert.equal(code, 1);
    assert.equal(pinged, false);
  });

  test('retorna código 2 si falla la conexión o falla prisma migrate deploy', async () => {
    const capConn = captureIo();
    const codeConn = await runInstallDedicatedCli([], BASE_ENV, {
      io: capConn.io,
      prismaClient: makeFakeDb({ pingError: new Error('ECONNREFUSED') })
    });
    assert.equal(codeConn, 2);

    const capMig = captureIo();
    const codeMig = await runInstallDedicatedCli([], BASE_ENV, {
      io: capMig.io,
      prismaClient: makeFakeDb({ count: 0 }),
      migrateDeploy: async () => {
        throw new Error('migration failed');
      }
    });
    assert.equal(codeMig, 2);
    assert.match(capMig.err.join('\n'), /migraciones/);
  });

  test('encadena migrate deploy y luego provisionTenant() en orden, mostrando el resumen final', async () => {
    const cap = captureIo();
    const steps: string[] = [];

    const code = await runInstallDedicatedCli([], BASE_ENV, {
      io: cap.io,
      prismaClient: makeFakeDb({ count: 0 }),
      migrateDeploy: async () => {
        steps.push('migrate');
      },
      provision: async (_input, options) => {
        steps.push(`provision:${options?.source}`);
        return {
          created: true,
          tenantId: 't-1',
          slug: 'local-demo',
          branchId: 'b-1',
          adminUserId: 'u-1',
          temporaryPassword: 'TempPassword1234'
        };
      }
    });

    assert.equal(code, 0);
    assert.deepEqual(steps, ['migrate', 'provision:install:dedicated']);
    const output = cap.out.join('\n');
    assert.match(output, /TempPassword1234/);
    assert.match(output, /DEPLOYMENT_MODE=dedicated/);
    assert.match(output, /DEFAULT_TENANT_SLUG=local-demo/);
  });

  test('propaga conflicto de provisionTenant con código 1', async () => {
    const cap = captureIo();
    const code = await runInstallDedicatedCli([], BASE_ENV, {
      io: cap.io,
      prismaClient: makeFakeDb({ count: 0 }),
      migrateDeploy: async () => {},
      provision: async () => {
        throw new ProvisioningConflictError('conflicto de prueba');
      }
    });
    assert.equal(code, 1);
    assert.match(cap.err.join('\n'), /conflicto de prueba/);
  });

  test('limpia el placeholder vacío residual de M1 en bases nuevas, pero rechaza si tiene datos', async () => {
    const emptyLegacy = {
      id: M1_LEGACY_PLACEHOLDER_TENANT_ID,
      slug: M1_LEGACY_PLACEHOLDER_SLUG,
      _count: { users: 0, branches: 0, products: 0, categories: 0, orders: 0 }
    };
    let deletedId = '';
    const capOk = captureIo();
    const codeOk = await runInstallDedicatedCli([], BASE_ENV, {
      io: capOk.io,
      prismaClient: makeFakeDb({
        count: 1,
        existingTenant: emptyLegacy,
        onDelete: (args) => {
          deletedId = (args as { where: { id: string } }).where.id;
        }
      }),
      migrateDeploy: async () => {},
      provision: async () => ({
        created: true,
        tenantId: 't-new',
        slug: 'local-demo',
        branchId: 'b-new',
        adminUserId: 'u-new',
        temporaryPassword: 'TempPassword9999'
      })
    });
    assert.equal(codeOk, 0);
    assert.equal(deletedId, M1_LEGACY_PLACEHOLDER_TENANT_ID);

    const populatedLegacy = {
      ...emptyLegacy,
      _count: { users: 1, branches: 0, products: 0, categories: 0, orders: 0 }
    };
    let deletedPopulated = false;
    const capBlocked = captureIo();
    const codeBlocked = await runInstallDedicatedCli([], BASE_ENV, {
      io: capBlocked.io,
      prismaClient: makeFakeDb({
        count: 1,
        existingTenant: populatedLegacy,
        onDelete: () => {
          deletedPopulated = true;
        }
      }),
      migrateDeploy: async () => {}
    });
    assert.equal(codeBlocked, 1);
    assert.equal(deletedPopulated, false);
  });
});
