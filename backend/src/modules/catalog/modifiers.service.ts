import { Prisma } from '@prisma/client';
import type { TenantPrismaClient } from '../../config/tenantPrisma';
import { invalidateTenantStorefrontCache } from '../../shared/cache/storefrontCache';
import { AppError } from '../../shared/errors/AppError';
import type { ModifierGroupDto, ModifierOptionDto, ModifierSelectionType } from '../../shared/types';

const { logAuditAction } = require('../../config/db') as {
  logAuditAction: (params: {
    tenantId?: string | null;
    userId: string;
    branchId?: string | null;
    action: string;
    details: string;
  }) => Promise<void>;
};

export interface CreateModifierOptionInput {
  name: string;
  priceDelta?: number;
  isAvailable?: boolean;
  sortOrder?: number | null;
}

export interface UpdateModifierOptionInput {
  name?: string;
  priceDelta?: number;
  isAvailable?: boolean;
  sortOrder?: number;
}

export interface CreateModifierGroupInput {
  name: string;
  selectionType?: ModifierSelectionType;
  minSelect?: number;
  maxSelect?: number | null;
  sortOrder?: number | null;
  options?: CreateModifierOptionInput[];
}

export interface UpdateModifierGroupInput {
  name?: string;
  selectionType?: ModifierSelectionType;
  minSelect?: number;
  maxSelect?: number;
  sortOrder?: number;
}

export interface AssignProductModifierGroupItem {
  groupId: string;
  sortOrder?: number;
}

const MODIFIER_GROUP_INCLUDE = {
  options: {
    orderBy: [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }]
  },
  _count: {
    select: { productGroups: true }
  }
};

export function validateModifierSelectionRules(
  selectionType: ModifierSelectionType,
  minSelect: number,
  maxSelect: number
): void {
  if (!Number.isInteger(minSelect) || minSelect < 0) {
    throw AppError.badRequest('minSelect debe ser un entero mayor o igual a 0.', 'INVALID_MODIFIER_RULES');
  }
  if (!Number.isInteger(maxSelect) || maxSelect < 1) {
    throw AppError.badRequest('maxSelect debe ser un entero mayor o igual a 1.', 'INVALID_MODIFIER_RULES');
  }
  if (maxSelect < minSelect) {
    throw AppError.badRequest('maxSelect no puede ser menor que minSelect.', 'INVALID_MODIFIER_RULES');
  }

  if (selectionType === 'SINGLE' && (maxSelect !== 1 || minSelect > 1)) {
    throw AppError.badRequest(
      'Un grupo SINGLE solo admite minSelect entre 0 y 1 y maxSelect igual a 1.',
      'INVALID_MODIFIER_RULES'
    );
  }
}

export function serializeModifierOption(opt: {
  id: string;
  tenantId: string;
  groupId: string;
  name: string;
  priceDelta: number;
  isAvailable: boolean;
  sortOrder: number;
  createdAt?: Date;
  updatedAt?: Date;
}): ModifierOptionDto {
  return {
    id: opt.id,
    tenantId: opt.tenantId,
    groupId: opt.groupId,
    name: opt.name,
    priceDelta: opt.priceDelta,
    isAvailable: opt.isAvailable,
    sortOrder: opt.sortOrder,
    createdAt: opt.createdAt,
    updatedAt: opt.updatedAt
  };
}

export function serializeModifierGroup(group: {
  id: string;
  tenantId: string;
  name: string;
  selectionType: ModifierSelectionType;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  createdAt?: Date;
  updatedAt?: Date;
  options?: Array<{
    id: string;
    tenantId: string;
    groupId: string;
    name: string;
    priceDelta: number;
    isAvailable: boolean;
    sortOrder: number;
    createdAt?: Date;
    updatedAt?: Date;
  }>;
  _count?: { productGroups: number };
}): ModifierGroupDto {
  return {
    id: group.id,
    tenantId: group.tenantId,
    name: group.name,
    selectionType: group.selectionType,
    minSelect: group.minSelect,
    maxSelect: group.maxSelect,
    sortOrder: group.sortOrder,
    options: (group.options || []).map(serializeModifierOption),
    ...(group._count ? { assignedProductsCount: group._count.productGroups } : {}),
    createdAt: group.createdAt,
    updatedAt: group.updatedAt
  };
}

function isPrismaNotFoundError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025';
}

export async function listModifierGroups(
  db: TenantPrismaClient,
  options: { includeUnavailableOptions?: boolean } = {}
): Promise<ModifierGroupDto[]> {
  const includeUnavailable = options.includeUnavailableOptions ?? true;

  const groups = await db.modifierGroup.findMany({
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    include: {
      options: {
        ...(includeUnavailable ? {} : { where: { isAvailable: true } }),
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }]
      },
      _count: {
        select: { productGroups: true }
      }
    }
  });

  return groups.map(serializeModifierGroup);
}

export async function getModifierGroupById(db: TenantPrismaClient, id: string): Promise<ModifierGroupDto> {
  const group = await db.modifierGroup.findUnique({
    where: { id },
    include: MODIFIER_GROUP_INCLUDE
  });

  if (!group) {
    throw AppError.notFound('Grupo de modificadores no encontrado.', 'MODIFIER_GROUP_NOT_FOUND');
  }

  return serializeModifierGroup(group);
}

export async function createModifierGroup(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  input: CreateModifierGroupInput
): Promise<ModifierGroupDto> {
  const selectionType: ModifierSelectionType = input.selectionType ?? 'SINGLE';
  const minSelect = input.minSelect ?? 0;
  const optionItems = Array.isArray(input.options) ? input.options : [];
  const defaultMaxSelect = selectionType === 'SINGLE' ? 1 : Math.max(minSelect, optionItems.length || 1);
  const maxSelect = input.maxSelect ?? defaultMaxSelect;

  validateModifierSelectionRules(selectionType, minSelect, maxSelect);

  const created = await db.$transaction(async (tx) => {
    let sortOrder = input.sortOrder;
    if (sortOrder === undefined || sortOrder === null) {
      const aggregate = await tx.modifierGroup.aggregate({ _max: { sortOrder: true } });
      sortOrder = (aggregate._max.sortOrder ?? 0) + 1;
    }

    const group = await tx.modifierGroup.create({
      data: {
        tenantId,
        name: input.name.trim(),
        selectionType,
        minSelect,
        maxSelect,
        sortOrder
      }
    });

    if (optionItems.length > 0) {
      await tx.modifierOption.createMany({
        data: optionItems.map((opt, idx) => ({
          tenantId,
          groupId: group.id,
          name: opt.name.trim(),
          priceDelta: Math.max(0, Math.round(opt.priceDelta ?? 0)),
          isAvailable: opt.isAvailable ?? true,
          sortOrder: opt.sortOrder ?? idx + 1
        }))
      });
    }

    return tx.modifierGroup.findUniqueOrThrow({
      where: { id: group.id },
      include: MODIFIER_GROUP_INCLUDE
    });
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'CREATE_MODIFIER_GROUP',
    details: `Grupo de modificadores creado: ${created.name} (${created.selectionType}, ${created.options.length} opciones)`
  });

  invalidateTenantStorefrontCache(tenantId);
  return serializeModifierGroup(created);
}

export async function updateModifierGroup(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  id: string,
  input: UpdateModifierGroupInput
): Promise<ModifierGroupDto> {
  const existing = await db.modifierGroup.findUnique({ where: { id } });
  if (!existing) {
    throw AppError.notFound('Grupo de modificadores no encontrado.', 'MODIFIER_GROUP_NOT_FOUND');
  }

  const nextSelectionType = input.selectionType ?? existing.selectionType;
  const nextMinSelect = input.minSelect ?? existing.minSelect;
  const nextMaxSelect = input.maxSelect ?? existing.maxSelect;

  validateModifierSelectionRules(nextSelectionType, nextMinSelect, nextMaxSelect);

  const updated = await db.modifierGroup.update({
    where: { id },
    data: {
      name: input.name !== undefined ? input.name.trim() : undefined,
      selectionType: input.selectionType,
      minSelect: input.minSelect,
      maxSelect: input.maxSelect,
      sortOrder: input.sortOrder
    },
    include: MODIFIER_GROUP_INCLUDE
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'UPDATE_MODIFIER_GROUP',
    details: `Grupo de modificadores actualizado: ${updated.name} (${updated.selectionType} ${updated.minSelect}-${updated.maxSelect})`
  });

  invalidateTenantStorefrontCache(tenantId);
  return serializeModifierGroup(updated);
}

export async function deleteModifierGroup(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  id: string
): Promise<void> {
  const existing = await db.modifierGroup.findUnique({ where: { id } });
  if (!existing) {
    throw AppError.notFound('Grupo de modificadores no encontrado.', 'MODIFIER_GROUP_NOT_FOUND');
  }

  try {
    await db.modifierGroup.delete({ where: { id } });
  } catch (err) {
    if (isPrismaNotFoundError(err)) {
      throw AppError.notFound('Grupo de modificadores no encontrado.', 'MODIFIER_GROUP_NOT_FOUND');
    }
    throw err;
  }

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'DELETE_MODIFIER_GROUP',
    details: `Grupo de modificadores eliminado: ${existing.name}`
  });

  invalidateTenantStorefrontCache(tenantId);
}

export async function createModifierOption(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  groupId: string,
  input: CreateModifierOptionInput
): Promise<ModifierOptionDto> {
  const group = await db.modifierGroup.findUnique({ where: { id: groupId } });
  if (!group) {
    throw AppError.notFound('Grupo de modificadores no encontrado.', 'MODIFIER_GROUP_NOT_FOUND');
  }

  let sortOrder = input.sortOrder;
  if (sortOrder === undefined || sortOrder === null) {
    const aggregate = await db.modifierOption.aggregate({
      where: { groupId },
      _max: { sortOrder: true }
    });
    sortOrder = (aggregate._max.sortOrder ?? 0) + 1;
  }

  const created = await db.modifierOption.create({
    data: {
      tenantId,
      groupId,
      name: input.name.trim(),
      priceDelta: Math.max(0, Math.round(input.priceDelta ?? 0)),
      isAvailable: input.isAvailable ?? true,
      sortOrder
    }
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'CREATE_MODIFIER_OPTION',
    details: `Opción agregada a ${group.name}: ${created.name} (+$${created.priceDelta})`
  });

  invalidateTenantStorefrontCache(tenantId);
  return serializeModifierOption(created);
}

export async function updateModifierOption(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  id: string,
  input: UpdateModifierOptionInput
): Promise<ModifierOptionDto> {
  const existing = await db.modifierOption.findUnique({ where: { id } });
  if (!existing) {
    throw AppError.notFound('Opción de modificador no encontrada.', 'MODIFIER_OPTION_NOT_FOUND');
  }

  const updated = await db.modifierOption.update({
    where: { id },
    data: {
      name: input.name !== undefined ? input.name.trim() : undefined,
      priceDelta: input.priceDelta !== undefined ? Math.max(0, Math.round(input.priceDelta)) : undefined,
      isAvailable: input.isAvailable,
      sortOrder: input.sortOrder
    }
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'UPDATE_MODIFIER_OPTION',
    details: `Opción de modificador actualizada: ${updated.name} (+$${updated.priceDelta}, disponible=${updated.isAvailable})`
  });

  invalidateTenantStorefrontCache(tenantId);
  return serializeModifierOption(updated);
}

export async function deleteModifierOption(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  id: string
): Promise<void> {
  const existing = await db.modifierOption.findUnique({ where: { id } });
  if (!existing) {
    throw AppError.notFound('Opción de modificador no encontrada.', 'MODIFIER_OPTION_NOT_FOUND');
  }

  try {
    await db.modifierOption.delete({ where: { id } });
  } catch (err) {
    if (isPrismaNotFoundError(err)) {
      throw AppError.notFound('Opción de modificador no encontrada.', 'MODIFIER_OPTION_NOT_FOUND');
    }
    throw err;
  }

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'DELETE_MODIFIER_OPTION',
    details: `Opción de modificador eliminada: ${existing.name}`
  });

  invalidateTenantStorefrontCache(tenantId);
}

export async function getProductModifierGroups(db: TenantPrismaClient, productId: string) {
  const product = await db.product.findUnique({ where: { id: productId } });
  if (!product) {
    throw AppError.notFound('Producto no encontrado.', 'PRODUCT_NOT_FOUND');
  }

  const assignments = await db.productModifierGroup.findMany({
    where: { productId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    include: {
      group: {
        include: {
          options: {
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }]
          }
        }
      }
    }
  });

  return assignments.map((item) => ({
    id: item.id,
    groupId: item.groupId,
    sortOrder: item.sortOrder,
    group: serializeModifierGroup(item.group)
  }));
}

export async function replaceProductModifierGroups(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  productId: string,
  items: AssignProductModifierGroupItem[]
) {
  const deduped: Array<{ groupId: string; sortOrder: number }> = [];
  const seen = new Set<string>();
  items.forEach((item, idx) => {
    if (!seen.has(item.groupId)) {
      seen.add(item.groupId);
      deduped.push({
        groupId: item.groupId,
        sortOrder: item.sortOrder ?? idx + 1
      });
    }
  });

  const result = await db.$transaction(async (tx) => {
    const product = await tx.product.findUnique({ where: { id: productId } });
    if (!product) {
      throw AppError.notFound('Producto no encontrado.', 'PRODUCT_NOT_FOUND');
    }

    if (deduped.length > 0) {
      const groupIds = deduped.map((item) => item.groupId);
      const validGroups = await tx.modifierGroup.findMany({
        where: { id: { in: groupIds } },
        select: { id: true }
      });
      if (validGroups.length !== groupIds.length) {
        throw AppError.notFound(
          'Uno o más grupos de modificadores no existen en este comercio.',
          'MODIFIER_GROUP_NOT_FOUND'
        );
      }
    }

    await tx.productModifierGroup.deleteMany({ where: { productId } });

    if (deduped.length > 0) {
      await tx.productModifierGroup.createMany({
        data: deduped.map((item) => ({
          tenantId,
          productId,
          groupId: item.groupId,
          sortOrder: item.sortOrder
        }))
      });
    }

    const assignments = await tx.productModifierGroup.findMany({
      where: { productId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: {
        group: {
          include: {
            options: {
              orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }]
            }
          }
        }
      }
    });

    return {
      productName: product.name,
      modifierGroups: assignments.map((item) => ({
        id: item.id,
        groupId: item.groupId,
        sortOrder: item.sortOrder,
        group: serializeModifierGroup(item.group)
      }))
    };
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'ASSIGN_PRODUCT_MODIFIERS',
    details: `Modificadores asignados a ${result.productName}: ${result.modifierGroups.length} grupo(s)`
  });

  invalidateTenantStorefrontCache(tenantId);
  return result.modifierGroups;
}

export async function attachProductModifierGroup(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  productId: string,
  groupId: string,
  sortOrder?: number
) {
  const [product, group] = await Promise.all([
    db.product.findUnique({ where: { id: productId } }),
    db.modifierGroup.findUnique({ where: { id: groupId } })
  ]);

  if (!product) {
    throw AppError.notFound('Producto no encontrado.', 'PRODUCT_NOT_FOUND');
  }
  if (!group) {
    throw AppError.notFound('Grupo de modificadores no encontrado.', 'MODIFIER_GROUP_NOT_FOUND');
  }

  let resolvedSortOrder = sortOrder;
  if (resolvedSortOrder === undefined) {
    const aggregate = await db.productModifierGroup.aggregate({
      where: { productId },
      _max: { sortOrder: true }
    });
    resolvedSortOrder = (aggregate._max.sortOrder ?? 0) + 1;
  }

  const assignment = await db.productModifierGroup.upsert({
    where: {
      tenantId_productId_groupId: {
        tenantId,
        productId,
        groupId
      }
    },
    update: { sortOrder: resolvedSortOrder },
    create: {
      tenantId,
      productId,
      groupId,
      sortOrder: resolvedSortOrder
    },
    include: {
      group: {
        include: {
          options: {
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }]
          }
        }
      }
    }
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'ATTACH_PRODUCT_MODIFIER_GROUP',
    details: `Grupo ${group.name} vinculado a producto ${product.name}`
  });

  invalidateTenantStorefrontCache(tenantId);
  return {
    id: assignment.id,
    groupId: assignment.groupId,
    sortOrder: assignment.sortOrder,
    group: serializeModifierGroup(assignment.group)
  };
}

export async function detachProductModifierGroup(
  db: TenantPrismaClient,
  tenantId: string,
  userId: string,
  productId: string,
  groupId: string
): Promise<void> {
  const existing = await db.productModifierGroup.findUnique({
    where: {
      tenantId_productId_groupId: {
        tenantId,
        productId,
        groupId
      }
    },
    include: {
      product: { select: { name: true } },
      group: { select: { name: true } }
    }
  });

  if (!existing) {
    throw AppError.notFound(
      'El grupo de modificadores no está asignado a este producto.',
      'PRODUCT_MODIFIER_NOT_FOUND'
    );
  }

  await db.productModifierGroup.delete({
    where: {
      tenantId_productId_groupId: {
        tenantId,
        productId,
        groupId
      }
    }
  });

  await logAuditAction({
    tenantId,
    userId,
    branchId: null,
    action: 'DETACH_PRODUCT_MODIFIER_GROUP',
    details: `Grupo ${existing.group.name} desvinculado de producto ${existing.product.name}`
  });

  invalidateTenantStorefrontCache(tenantId);
}
