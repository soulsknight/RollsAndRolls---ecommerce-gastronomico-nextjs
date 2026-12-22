import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Prisma, PrismaClient } from '@prisma/client';
import { BCRYPT_ROUNDS } from '../auth/auth.service';
import {
  provisionTenantSchema,
  type PlanCode,
  type ProvisionTenantData,
  type ProvisionTenantInput
} from './provisioning.validation';

const { basePrisma } = require('../../config/db') as { basePrisma: PrismaClient | null };

/**
 * Presets de plan (M8.1). Las claves son exactamente las que leen los módulos
 * (`enabledModulesJson`). Los modelos de plan en base de datos llegan en M8.3.
 */
export const PLAN_PRESETS: Readonly<Record<PlanCode, Readonly<Record<string, boolean>>>> = {
  BASE: {
    delivery: true,
    pickup: true,
    mercadopago: true,
    transbank: true,
    cash: true,
    transfer: true,
    dteSii: false,
    loyalty: false,
    customBuilder: false,
    manualPos: true,
    kds: true,
    multiLang: false
  },
  PRO: {
    delivery: true,
    pickup: true,
    mercadopago: true,
    transbank: true,
    cash: true,
    transfer: true,
    dteSii: true,
    loyalty: true,
    customBuilder: true,
    manualPos: true,
    kds: true,
    multiLang: true
  }
};

const TEMP_PASSWORD_LENGTH = 16;
// Sin caracteres ambiguos (0/O, 1/l/I) para que se pueda dictar o copiar sin errores.
const TEMP_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

export type ProvisioningStep = 'tenant' | 'domain' | 'settings' | 'branch' | 'admin' | 'audit';

export interface ProvisionTenantOptions {
  /** Origen del alta, solo para el registro de auditoría (por ejemplo "cli" o "platform-admin"). */
  source?: string;
  /** Cliente Prisma sin guard de tenant. Por defecto, el de la aplicación. */
  prismaClient?: PrismaClient;
  /** Solo para tests: se ejecuta tras cada paso dentro de la transacción; si lanza, se revierte todo. */
  afterStepHook?: (step: ProvisioningStep) => void | Promise<void>;
}

export interface ProvisionTenantResult {
  /** true si esta ejecución creó el tenant; false si ya existía idéntico (idempotencia). */
  created: boolean;
  tenantId: string;
  slug: string;
  branchId: string | null;
  adminUserId: string | null;
  /** Solo presente cuando `created` es true. Se muestra una única vez. */
  temporaryPassword?: string;
}

export class ProvisioningConflictError extends Error {
  readonly code = 'PROVISIONING_CONFLICT';
  constructor(message: string) {
    super(message);
    this.name = 'ProvisioningConflictError';
  }
}

export class ProvisioningValidationError extends Error {
  readonly code = 'PROVISIONING_INVALID_INPUT';
  readonly issues: Array<{ path: string; message: string }>;
  constructor(issues: Array<{ path: string; message: string }>) {
    super(`Datos de aprovisionamiento inválidos: ${issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`);
    this.name = 'ProvisioningValidationError';
    this.issues = issues;
  }
}

export function generateTemporaryPassword(length = TEMP_PASSWORD_LENGTH): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += TEMP_PASSWORD_ALPHABET[crypto.randomInt(TEMP_PASSWORD_ALPHABET.length)];
  }
  return out;
}

function requireClient(options: ProvisionTenantOptions): PrismaClient {
  const client = options.prismaClient ?? basePrisma;
  if (!client) {
    throw new Error('DB_UNAVAILABLE: DATABASE_URL no está configurada.');
  }
  return client;
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === 'P2002';
}

/**
 * Compara el tenant existente con la entrada. La idempotencia es SOLO de creación:
 * se comparan slug, plan, dominio y email del administrador; el resto de campos no se actualiza.
 */
async function findExisting(
  db: PrismaClient,
  data: ProvisionTenantData
): Promise<ProvisionTenantResult | null> {
  const tenant = await db.tenant.findUnique({
    where: { slug: data.slug },
    select: {
      id: true,
      planCode: true,
      domains: { select: { domain: true } },
      branches: { select: { id: true }, orderBy: { createdAt: 'asc' }, take: 1 },
      users: {
        where: { role: 'TENANT_ADMIN', email: data.admin.email },
        select: { id: true },
        take: 1
      }
    }
  });

  if (!tenant) {
    return null;
  }

  const differences: string[] = [];
  if (tenant.planCode !== data.plan) {
    differences.push(`plan (existente ${tenant.planCode}, solicitado ${data.plan})`);
  }
  if (data.domain && !tenant.domains.some((d) => d.domain === data.domain)) {
    differences.push(`dominio (${data.domain} no está registrado en el tenant)`);
  }
  if (tenant.users.length === 0) {
    differences.push(`administrador (${data.admin.email} no es TENANT_ADMIN del tenant)`);
  }
  if (differences.length > 0) {
    throw new ProvisioningConflictError(
      `El tenant "${data.slug}" ya existe con datos distintos: ${differences.join(', ')}. No se sobrescribe.`
    );
  }

  return {
    created: false,
    tenantId: tenant.id,
    slug: data.slug,
    branchId: tenant.branches[0]?.id ?? null,
    adminUserId: tenant.users[0]?.id ?? null
  };
}

async function assertDomainFree(db: PrismaClient, data: ProvisionTenantData): Promise<void> {
  if (!data.domain) return;
  const owner = await db.tenantDomain.findUnique({
    where: { domain: data.domain },
    select: { tenant: { select: { slug: true } } }
  });
  if (owner && owner.tenant.slug !== data.slug) {
    throw new ProvisioningConflictError(`El dominio "${data.domain}" ya pertenece a otro tenant.`);
  }
}

export function parseProvisionInput(input: unknown): ProvisionTenantData {
  const parsed = provisionTenantSchema.safeParse(input);
  if (!parsed.success) {
    throw new ProvisioningValidationError(
      parsed.error.issues.map((issue) => ({ path: issue.path.join('.') || '(raíz)', message: issue.message }))
    );
  }
  return parsed.data;
}

/**
 * Aprovisiona un tenant completo en UNA transacción: Tenant, TenantDomain, TenantSettings,
 * primera Branch y un TENANT_ADMIN con contraseña temporal aleatoria (mustChangePassword).
 * El catálogo queda vacío. El tenantId lo genera la base; nunca viene de la entrada.
 */
export async function provisionTenant(
  input: ProvisionTenantInput | unknown,
  options: ProvisionTenantOptions = {}
): Promise<ProvisionTenantResult> {
  const data = parseProvisionInput(input);
  const db = requireClient(options);
  const source = options.source || 'api';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    await assertDomainFree(db, data);
    const existing = await findExisting(db, data);
    if (existing) {
      return existing;
    }

    // bcrypt es CPU intensivo: se calcula fuera de la transacción.
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, BCRYPT_ROUNDS);
    const hook = options.afterStepHook;

    try {
      const result = await db.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const tenant = await tx.tenant.create({
            data: {
              slug: data.slug,
              name: data.name,
              legalName: data.legalName ?? null,
              rut: data.rut ?? null,
              status: 'ACTIVE',
              planCode: data.plan
            },
            select: { id: true }
          });
          await hook?.('tenant');

          if (data.domain) {
            await tx.tenantDomain.create({
              data: { tenantId: tenant.id, domain: data.domain, isPrimary: true }
            });
          }
          await hook?.('domain');

          await tx.tenantSettings.create({
            data: {
              tenantId: tenant.id,
              openTime: '09:00',
              closeTime: '21:00',
              junaebAcceptedText: '',
              enabledModulesJson: { ...PLAN_PRESETS[data.plan] }
            }
          });
          await hook?.('settings');

          const branch = await tx.branch.create({
            data: {
              tenantId: tenant.id,
              name: data.branch.name,
              address: data.branch.address,
              commune: data.branch.commune,
              phone: data.branch.phone,
              whatsapp: data.branch.whatsapp,
              mapsUrl: data.branch.mapsUrl ?? '',
              scheduleText: data.branch.scheduleText ?? 'Horario por configurar'
            },
            select: { id: true }
          });
          await hook?.('branch');

          const admin = await tx.user.create({
            data: {
              tenantId: tenant.id,
              email: data.admin.email,
              firstName: data.admin.firstName,
              lastName: data.admin.lastName ?? null,
              role: 'TENANT_ADMIN',
              branchId: null,
              passwordHash,
              emailVerified: true,
              emailVerifiedAt: new Date(),
              isActive: true,
              mustChangePassword: true
            },
            select: { id: true }
          });
          await hook?.('admin');

          // AuditLog.userId es obligatorio: se usa el administrador recién creado. Sin la contraseña.
          await tx.auditLog.create({
            data: {
              tenantId: tenant.id,
              userId: admin.id,
              branchId: null,
              action: 'PROVISION_TENANT',
              details: `PROVISION_TENANT (${source}): tenant ${data.slug}, plan ${data.plan}, administrador ${data.admin.email}.`
            }
          });
          await hook?.('audit');

          return { tenantId: tenant.id, branchId: branch.id, adminUserId: admin.id };
        },
        { timeout: 30000, maxWait: 10000 }
      );

      return { created: true, slug: data.slug, ...result, temporaryPassword };
    } catch (err) {
      // Carrera por el mismo slug/dominio: se relee y se reaplica la lógica de idempotencia.
      if (isUniqueViolation(err) && attempt === 0) {
        continue;
      }
      throw err;
    }
  }

  throw new Error('No se pudo aprovisionar el tenant tras reintentar.');
}

export interface ResetProvisionedAdminResult {
  adminUserId: string;
  temporaryPassword: string;
}

/**
 * Regenera la contraseña temporal de un TENANT_ADMIN que AÚN NO la ha cambiado
 * (mustChangePassword sigue activo). Invalida sesiones previas. No sirve para
 * administradores que ya eligieron su propia contraseña.
 */
export async function resetProvisionedAdminPassword(
  params: { slug: string; email: string },
  options: ProvisionTenantOptions = {}
): Promise<ResetProvisionedAdminResult> {
  const db = requireClient(options);
  const slug = String(params.slug || '')
    .trim()
    .toLowerCase();
  const email = String(params.email || '')
    .trim()
    .toLowerCase();

  const tenant = await db.tenant.findUnique({ where: { slug }, select: { id: true } });
  if (!tenant) {
    throw new ProvisioningConflictError(`El tenant "${slug}" no existe.`);
  }
  const admin = await db.user.findFirst({
    where: { tenantId: tenant.id, email, role: 'TENANT_ADMIN', deletedAt: null },
    select: { id: true, mustChangePassword: true }
  });
  if (!admin) {
    throw new ProvisioningConflictError(`No existe un TENANT_ADMIN con ese correo en "${slug}".`);
  }
  if (!admin.mustChangePassword) {
    throw new ProvisioningConflictError(
      'El administrador ya cambió su contraseña: use el flujo "Olvidé mi contraseña".'
    );
  }

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await bcrypt.hash(temporaryPassword, BCRYPT_ROUNDS);
  await db.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.user.update({
      where: { id: admin.id },
      data: {
        passwordHash,
        mustChangePassword: true,
        tokenVersion: { increment: 1 },
        failedLoginAttempts: 0,
        lockedUntil: null
      }
    });
    await tx.auditLog.create({
      data: {
        tenantId: tenant.id,
        userId: admin.id,
        action: 'PROVISION_RESET_ADMIN_PASSWORD',
        details: `PROVISION_RESET_ADMIN_PASSWORD (${options.source || 'cli'}): contraseña temporal regenerada para ${email}.`
      }
    });
  });

  return { adminUserId: admin.id, temporaryPassword };
}
