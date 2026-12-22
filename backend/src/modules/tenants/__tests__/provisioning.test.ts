import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import bcrypt from 'bcryptjs';
import { parseCliInput, runCli } from '../provisioning.cli';
import {
  PLAN_PRESETS,
  ProvisioningConflictError,
  ProvisioningValidationError,
  generateTemporaryPassword,
  provisionTenant,
  resetProvisionedAdminPassword
} from '../provisioning.service';

const { basePrisma } = require('../../../config/db') as {
  basePrisma: import('@prisma/client').PrismaClient;
};

const PREFIX = 'm81-prov';
const slugs = {
  full: `${PREFIX}-full`,
  pro: `${PREFIX}-pro`,
  idem: `${PREFIX}-idem`,
  conflict: `${PREFIX}-conflict`,
  race: `${PREFIX}-race`,
  rollback: `${PREFIX}-rollback`,
  reset: `${PREFIX}-reset`,
  cli: `${PREFIX}-cli`
};
const ALL_SLUGS = Object.values(slugs);

function input(slug: string, overrides: Record<string, unknown> = {}) {
  return {
    slug,
    name: `Local ${slug}`,
    plan: 'BASE',
    domain: `${slug}.local`,
    admin: { email: `Admin@${slug}.local`, firstName: 'Ana', lastName: 'Pérez' },
    branch: {
      name: 'Casa Matriz',
      address: 'Av. Principal 123',
      commune: 'Rancagua',
      phone: '+56 9 1111 1111',
      whatsapp: '+56 9 1111 1111'
    },
    ...overrides
  };
}

async function cleanup(): Promise<void> {
  const tenants = await basePrisma.tenant.findMany({
    where: { slug: { in: ALL_SLUGS } },
    select: { id: true }
  });
  const ids = tenants.map((t) => t.id);
  if (ids.length === 0) return;
  await basePrisma.auditLog.deleteMany({ where: { tenantId: { in: ids } } });
  await basePrisma.user.deleteMany({ where: { tenantId: { in: ids } } });
  await basePrisma.branch.deleteMany({ where: { tenantId: { in: ids } } });
  await basePrisma.tenantSettings.deleteMany({ where: { tenantId: { in: ids } } });
  await basePrisma.tenantDomain.deleteMany({ where: { tenantId: { in: ids } } });
  await basePrisma.tenant.deleteMany({ where: { id: { in: ids } } });
}

async function countRows(slug: string) {
  const tenant = await basePrisma.tenant.findUnique({ where: { slug }, select: { id: true } });
  if (!tenant) return { tenants: 0, domains: 0, settings: 0, branches: 0, users: 0, audits: 0 };
  const where = { tenantId: tenant.id };
  const [domains, settings, branches, users, audits] = await Promise.all([
    basePrisma.tenantDomain.count({ where }),
    basePrisma.tenantSettings.count({ where }),
    basePrisma.branch.count({ where }),
    basePrisma.user.count({ where }),
    basePrisma.auditLog.count({ where })
  ]);
  return { tenants: 1, domains, settings, branches, users, audits };
}

describe('M8.1 — provisionTenant() y CLI provision:tenant (base real)', () => {
  before(cleanup);
  after(async () => {
    await cleanup();
    await basePrisma.$disconnect();
  });

  test('alta completa: crea tenant, dominio, ajustes, sucursal y TENANT_ADMIN con contraseña temporal', async () => {
    const result = await provisionTenant(input(slugs.full), { source: 'test' });
    assert.equal(result.created, true);
    assert.ok(result.temporaryPassword && result.temporaryPassword.length >= 16);

    const tenant = await basePrisma.tenant.findUniqueOrThrow({
      where: { slug: slugs.full },
      include: {
        domains: true,
        settings: true,
        branches: true,
        users: true,
        products: true,
        categories: true
      }
    });
    assert.equal(tenant.id, result.tenantId);
    assert.equal(tenant.status, 'ACTIVE');
    assert.equal(tenant.planCode, 'BASE');
    assert.equal(tenant.domains.length, 1);
    assert.equal(tenant.domains[0]?.domain, `${slugs.full}.local`);
    assert.equal(tenant.domains[0]?.isPrimary, true);
    assert.deepEqual(tenant.settings?.enabledModulesJson, PLAN_PRESETS.BASE);
    assert.equal(tenant.settings?.junaebAcceptedText, '');
    assert.equal(tenant.branches.length, 1);
    assert.equal(tenant.branches[0]?.id, result.branchId);
    assert.equal(tenant.products.length, 0, 'el catálogo debe partir vacío');
    assert.equal(tenant.categories.length, 0, 'el catálogo debe partir vacío');

    assert.equal(tenant.users.length, 1);
    const admin = tenant.users[0]!;
    assert.equal(admin.id, result.adminUserId);
    assert.equal(admin.role, 'TENANT_ADMIN');
    assert.equal(admin.branchId, null);
    assert.equal(admin.email, `admin@${slugs.full}.local`, 'el correo se normaliza a minúsculas');
    assert.equal(admin.mustChangePassword, true);
    assert.equal(await bcrypt.compare(result.temporaryPassword!, admin.passwordHash || ''), true);

    const audit = await basePrisma.auditLog.findMany({ where: { tenantId: tenant.id } });
    assert.equal(audit.length, 1);
    assert.equal(audit[0]?.action, 'PROVISION_TENANT');
    assert.equal(audit[0]?.userId, admin.id);
    assert.ok(audit[0]?.details.includes('(test)'));
    assert.ok(
      !audit[0]?.details.includes(result.temporaryPassword!),
      'la contraseña no debe quedar en auditoría'
    );
  });

  test('el preset PRO activa los módulos premium', async () => {
    await provisionTenant(input(slugs.pro, { plan: 'PRO' }));
    const settings = await basePrisma.tenantSettings.findFirstOrThrow({
      where: { tenant: { slug: slugs.pro } }
    });
    assert.deepEqual(settings.enabledModulesJson, PLAN_PRESETS.PRO);
    const modules = settings.enabledModulesJson as Record<string, boolean>;
    assert.equal(modules.dteSii, true);
    assert.equal(modules.customBuilder, true);
  });

  test('idempotencia: repetir con los mismos datos no duplica ni revela otra contraseña', async () => {
    const first = await provisionTenant(input(slugs.idem));
    const before = await countRows(slugs.idem);
    const second = await provisionTenant(input(slugs.idem));

    assert.equal(first.created, true);
    assert.equal(second.created, false);
    assert.equal(second.temporaryPassword, undefined);
    assert.equal(second.tenantId, first.tenantId);
    assert.equal(second.branchId, first.branchId);
    assert.equal(second.adminUserId, first.adminUserId);
    assert.deepEqual(await countRows(slugs.idem), before);

    const admin = await basePrisma.user.findUniqueOrThrow({ where: { id: first.adminUserId! } });
    assert.equal(await bcrypt.compare(first.temporaryPassword!, admin.passwordHash || ''), true);
  });

  test('conflictos: mismo slug con otro plan o admin, y dominio ya usado por otro tenant', async () => {
    await provisionTenant(input(slugs.conflict));

    await assert.rejects(
      provisionTenant(input(slugs.conflict, { plan: 'PRO' })),
      (err: unknown) => err instanceof ProvisioningConflictError && /plan/.test(err.message)
    );
    await assert.rejects(
      provisionTenant(input(slugs.conflict, { admin: { email: 'otro@x.cl', firstName: 'Otro' } })),
      (err: unknown) => err instanceof ProvisioningConflictError && /administrador/.test(err.message)
    );
    await assert.rejects(
      provisionTenant(input(slugs.rollback, { domain: `${slugs.conflict}.local` })),
      (err: unknown) => err instanceof ProvisioningConflictError && /dominio/.test(err.message)
    );
    assert.deepEqual(await countRows(slugs.rollback), {
      tenants: 0,
      domains: 0,
      settings: 0,
      branches: 0,
      users: 0,
      audits: 0
    });
  });

  test('carrera: dos aprovisionamientos concurrentes del mismo slug crean un solo tenant', async () => {
    const [a, b] = await Promise.all([
      provisionTenant(input(slugs.race)),
      provisionTenant(input(slugs.race))
    ]);
    assert.equal([a, b].filter((r) => r.created).length, 1);
    assert.equal(a.tenantId, b.tenantId);
    const counts = await countRows(slugs.race);
    assert.equal(counts.users, 1);
    assert.equal(counts.branches, 1);
    assert.equal(counts.domains, 1);
  });

  test('rollback determinista: un fallo a mitad de camino no deja ninguna fila y se puede reintentar', async () => {
    for (const failAt of ['tenant', 'settings', 'branch', 'admin', 'audit'] as const) {
      await assert.rejects(
        provisionTenant(input(slugs.rollback), {
          afterStepHook: (step) => {
            if (step === failAt) throw new Error(`fallo inyectado en ${step}`);
          }
        }),
        /fallo inyectado/
      );
      assert.deepEqual(
        await countRows(slugs.rollback),
        { tenants: 0, domains: 0, settings: 0, branches: 0, users: 0, audits: 0 },
        `quedaron filas tras fallar en "${failAt}"`
      );
    }
    const retry = await provisionTenant(input(slugs.rollback));
    assert.equal(retry.created, true);
  });

  test('validación: slug, RUT, dominio, plan, correo y claves desconocidas', async () => {
    const bad = async (overrides: Record<string, unknown>, pattern: RegExp) =>
      assert.rejects(
        provisionTenant(input(`${PREFIX}-val`, overrides)),
        (err: unknown) => err instanceof ProvisioningValidationError && pattern.test(err.message)
      );

    await bad({ slug: 'AB' }, /slug/);
    await bad({ slug: 'con espacio' }, /slug/);
    await bad({ slug: 'platform' }, /reservada/);
    await bad({ slug: '-malo' }, /slug/);
    await bad({ rut: '12.345.678-0' }, /RUT/);
    await bad({ domain: 'https://x.cl/ruta' }, /domain/);
    await bad({ plan: 'ENTERPRISE' }, /plan/);
    await bad({ admin: { email: 'no-es-correo', firstName: 'A' } }, /admin\.email/);
    await bad({ tenantId: 'forzado' }, /tenantId|Unrecognized/i);
    await bad({ branch: { name: 'X' } }, /branch/);
    assert.equal((await countRows(`${PREFIX}-val`)).tenants, 0);

    const ok = generateTemporaryPassword();
    assert.equal(ok.length, 16);
    assert.ok(!/[0OIl1]/.test(ok), 'sin caracteres ambiguos');
    assert.notEqual(generateTemporaryPassword(), generateTemporaryPassword());
  });

  test('reset de contraseña temporal: solo mientras no se haya cambiado, e invalida sesiones', async () => {
    const first = await provisionTenant(input(slugs.reset));
    const email = `admin@${slugs.reset}.local`;
    const before = await basePrisma.user.findUniqueOrThrow({ where: { id: first.adminUserId! } });

    const reset = await resetProvisionedAdminPassword({ slug: slugs.reset, email }, { source: 'test' });
    const after = await basePrisma.user.findUniqueOrThrow({ where: { id: first.adminUserId! } });
    assert.notEqual(reset.temporaryPassword, first.temporaryPassword);
    assert.equal(await bcrypt.compare(reset.temporaryPassword, after.passwordHash || ''), true);
    assert.equal(await bcrypt.compare(first.temporaryPassword!, after.passwordHash || ''), false);
    assert.equal(after.tokenVersion, before.tokenVersion + 1);
    assert.equal(after.mustChangePassword, true);

    await basePrisma.user.update({ where: { id: first.adminUserId! }, data: { mustChangePassword: false } });
    await assert.rejects(
      resetProvisionedAdminPassword({ slug: slugs.reset, email }),
      (err: unknown) => err instanceof ProvisioningConflictError && /ya cambió/.test(err.message)
    );
  });

  test('CLI: flags tienen prioridad sobre variables de entorno y los códigos de salida son correctos', async () => {
    const parsed = parseCliInput(['--slug', 'desde-flag', '--branch-name', 'Sucursal Flag'], {
      PROVISION_SLUG: 'desde-env',
      PROVISION_NAME: 'Nombre Env',
      PROVISION_ADMIN_EMAIL: 'a@b.cl'
    });
    assert.deepEqual(parsed.input, {
      slug: 'desde-flag',
      name: 'Nombre Env',
      admin: { email: 'a@b.cl' },
      branch: { name: 'Sucursal Flag' }
    });
    assert.throws(() => parseCliInput(['--no-existe', 'x'], {}));

    const env = {
      PROVISION_SLUG: slugs.cli,
      PROVISION_NAME: 'Local CLI',
      PROVISION_DOMAIN: `${slugs.cli}.local`,
      PROVISION_ADMIN_EMAIL: `admin@${slugs.cli}.local`,
      PROVISION_ADMIN_FIRST_NAME: 'Cli',
      PROVISION_BRANCH_NAME: 'Matriz',
      PROVISION_BRANCH_ADDRESS: 'Calle 1',
      PROVISION_BRANCH_COMMUNE: 'Rancagua',
      PROVISION_BRANCH_PHONE: '+56911111111',
      PROVISION_BRANCH_WHATSAPP: '+56911111111'
    } as NodeJS.ProcessEnv;
    const capture = () => {
      const lines: string[] = [];
      return { lines, io: { out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) } };
    };

    const run1 = capture();
    assert.equal(await runCli([], env, run1.io), 0);
    const tenant = await basePrisma.tenant.findUniqueOrThrow({
      where: { slug: slugs.cli },
      include: { users: true }
    });
    const printed = run1.lines.join('\n');
    const password = run1.lines[run1.lines.length - 1]!.trim();
    assert.equal(await bcrypt.compare(password, tenant.users[0]?.passwordHash || ''), true);
    assert.ok(printed.includes('UNA sola vez'));

    const run2 = capture();
    assert.equal(await runCli([], env, run2.io), 0);
    assert.ok(
      !run2.lines.join('\n').includes(password),
      'la segunda ejecución no debe revelar la contraseña'
    );

    const run3 = capture();
    assert.equal(await runCli(['--plan', 'PRO'], env, run3.io), 1, 'conflicto => código 1');

    const run4 = capture();
    assert.equal(await runCli([], { ...env, PROVISION_SLUG: 'x' }, run4.io), 1, 'validación => código 1');

    // Sin dominio: no es error (el tenant ya existe igual), pero advierte por stderr.
    const run5 = capture();
    assert.equal(await runCli([], { ...env, PROVISION_DOMAIN: '' }, run5.io), 0);
    assert.ok(run5.lines.join('\n').includes('ADVERTENCIA'), 'debe advertir que falta --domain');
  });
});
