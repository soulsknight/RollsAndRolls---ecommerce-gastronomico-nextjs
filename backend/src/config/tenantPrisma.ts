import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma, type PrismaClient } from '@prisma/client';
import { AppError } from '../shared/errors/AppError';

export interface TenantContext {
  tenantId: string;
  tenantSlug?: string;
}

export const SCOPED_TENANT_MODELS = new Set<string>([
  'TenantSettings',
  'Branch',
  'Category',
  'Product',
  'BranchProduct',
  'ModifierGroup',
  'ModifierOption',
  'ProductModifierGroup',
  'Coupon',
  'Order',
  'SupportTicket',
  'AuditLog',
  'LoyaltyGrant',
  'Address',
  'User',
  'PasswordResetToken',
  'TenantIntegration',
  'WebhookEvent'
]);

const COMPOUND_UNIQUE_KEYS = [
  'tenantId_slug',
  'tenantId_code',
  'tenantId_email',
  'tenantId_googleId',
  'tenantId_orderNumber',
  'tenantId_branchId_productId',
  'tenantId_productId_groupId',
  'tenantId_branchId_provider',
  'tenantId_provider_externalEventId'
] as const;

const tenantContextStorage = new AsyncLocalStorage<TenantContext>();

export function runWithTenantContext<T>(context: TenantContext, fn: () => T): T {
  return tenantContextStorage.run(context, fn);
}

export function getCurrentTenantContext(): TenantContext | undefined {
  return tenantContextStorage.getStore();
}

export function getCurrentTenantId(): string | undefined {
  return tenantContextStorage.getStore()?.tenantId;
}

type JsonObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneObject(value: unknown): JsonObject {
  return isPlainObject(value) ? { ...value } : {};
}

function normalizeAndClause(value: unknown): JsonObject[] {
  if (Array.isArray(value)) {
    return value.filter(isPlainObject);
  }
  if (isPlainObject(value)) {
    return [value];
  }
  return [];
}

function assertNoCrossTenantRelationMutation(relationValue: unknown, tenantId: string): void {
  if (!isPlainObject(relationValue)) {
    throw AppError.forbidden('Relación de tenant inválida.', 'TENANT_ISOLATION_VIOLATION');
  }

  for (const key of Object.keys(relationValue)) {
    if (key !== 'connect') {
      throw AppError.forbidden(
        'No está permitido mutar o desconectar la relación tenant desde una operación scoped.',
        'TENANT_ISOLATION_VIOLATION'
      );
    }
  }

  const connect = relationValue.connect;
  if (!isPlainObject(connect) || connect.id !== tenantId || Object.keys(connect).length !== 1) {
    throw AppError.forbidden(
      'Intento de asociar o reasignar el registro a otro tenant bloqueado.',
      'TENANT_ISOLATION_VIOLATION'
    );
  }
}

function sanitizeCreateRecord(rawItem: unknown, tenantId: string): JsonObject {
  const item = cloneObject(rawItem);

  if (item.tenantId !== undefined && item.tenantId !== tenantId) {
    throw AppError.forbidden('Intento de escritura cross-tenant bloqueado.', 'TENANT_ISOLATION_VIOLATION');
  }

  if (item.tenant !== undefined) {
    assertNoCrossTenantRelationMutation(item.tenant, tenantId);
    delete item.tenantId;
    return item;
  }

  item.tenantId = tenantId;
  return item;
}

function sanitizeUpdateRecord(rawData: unknown, tenantId: string): JsonObject {
  const data = cloneObject(rawData);

  if (data.tenantId !== undefined) {
    if (typeof data.tenantId === 'string') {
      if (data.tenantId !== tenantId) {
        throw AppError.forbidden(
          'No está permitido reasignar tenantId entre tenants.',
          'TENANT_ISOLATION_VIOLATION'
        );
      }
      delete data.tenantId;
    } else if (isPlainObject(data.tenantId) && data.tenantId.set === tenantId) {
      delete data.tenantId;
    } else {
      throw AppError.forbidden(
        'No está permitido reasignar tenantId entre tenants.',
        'TENANT_ISOLATION_VIOLATION'
      );
    }
  }

  if (data.tenant !== undefined) {
    assertNoCrossTenantRelationMutation(data.tenant, tenantId);
    delete data.tenant;
  }

  return data;
}

function assertNoExplicitCrossTenantUniqueWhere(where: JsonObject, tenantId: string): void {
  if (typeof where.tenantId === 'string' && where.tenantId !== tenantId) {
    throw AppError.forbidden('Intento de mutación cross-tenant bloqueado.', 'TENANT_ISOLATION_VIOLATION');
  }

  for (const compoundKey of COMPOUND_UNIQUE_KEYS) {
    const compoundVal = where[compoundKey];
    if (isPlainObject(compoundVal) && typeof compoundVal.tenantId === 'string') {
      if (compoundVal.tenantId !== tenantId) {
        throw AppError.forbidden('Intento de mutación cross-tenant bloqueado.', 'TENANT_ISOLATION_VIOLATION');
      }
    }
  }
}

function applyTenantToUniqueWhere(whereRaw: unknown, tenantId: string, strictMutation: boolean): JsonObject {
  const where = cloneObject(whereRaw);

  if (strictMutation) {
    assertNoExplicitCrossTenantUniqueWhere(where, tenantId);
  }

  const existingAnd = normalizeAndClause(where.AND);
  where.AND = [...existingAnd, { tenantId }];
  return where;
}

function applyTenantToFilterWhere(whereRaw: unknown, tenantId: string): JsonObject {
  if (!isPlainObject(whereRaw) || Object.keys(whereRaw).length === 0) {
    return { tenantId };
  }
  return {
    AND: [whereRaw, { tenantId }]
  };
}

function applyTenantGuard(
  model: string | undefined,
  operation: string,
  rawArgs: unknown,
  tenantId: string
): JsonObject {
  const args = cloneObject(rawArgs);

  if (!model || !SCOPED_TENANT_MODELS.has(model)) {
    return args;
  }

  switch (operation) {
    case 'findUnique':
    case 'findUniqueOrThrow': {
      args.where = applyTenantToUniqueWhere(args.where, tenantId, false);
      return args;
    }

    case 'findMany':
    case 'findFirst':
    case 'findFirstOrThrow':
    case 'count':
    case 'aggregate':
    case 'groupBy':
    case 'deleteMany': {
      args.where = applyTenantToFilterWhere(args.where, tenantId);
      return args;
    }

    case 'create': {
      args.data = sanitizeCreateRecord(args.data, tenantId);
      return args;
    }

    case 'createMany':
    case 'createManyAndReturn': {
      if (Array.isArray(args.data)) {
        args.data = args.data.map((item) => sanitizeCreateRecord(item, tenantId));
      } else {
        args.data = sanitizeCreateRecord(args.data, tenantId);
      }
      return args;
    }

    case 'update': {
      args.where = applyTenantToUniqueWhere(args.where, tenantId, true);
      args.data = sanitizeUpdateRecord(args.data, tenantId);
      return args;
    }

    case 'updateMany': {
      args.where = applyTenantToFilterWhere(args.where, tenantId);
      args.data = sanitizeUpdateRecord(args.data, tenantId);
      return args;
    }

    case 'delete': {
      args.where = applyTenantToUniqueWhere(args.where, tenantId, true);
      return args;
    }

    case 'upsert': {
      args.where = applyTenantToUniqueWhere(args.where, tenantId, true);
      args.create = sanitizeCreateRecord(args.create, tenantId);
      args.update = sanitizeUpdateRecord(args.update, tenantId);
      return args;
    }

    default: {
      args.where = applyTenantToFilterWhere(args.where, tenantId);
      return args;
    }
  }
}

export function createTenantPrisma(basePrisma: PrismaClient, tenantId: string) {
  const cleanTenantId = String(tenantId || '').trim();
  if (!cleanTenantId) {
    throw new Error('createTenantPrisma requiere un tenantId válido.');
  }

  return basePrisma.$extends(
    Prisma.defineExtension({
      name: `tenant-guard:${cleanTenantId}`,
      query: {
        $allModels: {
          $allOperations({ model, operation, args, query }) {
            const guardedArgs = applyTenantGuard(model, operation, args, cleanTenantId);
            return query(guardedArgs);
          }
        }
      }
    })
  );
}

export function createContextAwareTenantPrisma(basePrisma: PrismaClient) {
  return basePrisma.$extends(
    Prisma.defineExtension({
      name: 'tenant-context-guard',
      query: {
        $allModels: {
          $allOperations({ model, operation, args, query }) {
            const activeTenantId = getCurrentTenantId();
            if (!activeTenantId) {
              return query(args);
            }
            const guardedArgs = applyTenantGuard(model, operation, args, activeTenantId);
            return query(guardedArgs);
          }
        }
      }
    })
  );
}

export type TenantPrismaClient = ReturnType<typeof createTenantPrisma>;
export type ContextAwarePrismaClient = ReturnType<typeof createContextAwareTenantPrisma>;
