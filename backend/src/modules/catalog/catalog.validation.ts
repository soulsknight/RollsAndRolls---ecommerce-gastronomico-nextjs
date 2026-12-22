import { z } from 'zod';
import { safeMediaUrlSchema } from '../../shared/security/mediaUrl';

const nullableNumberOrString = z.union([z.number().finite(), z.string().trim(), z.null()]).optional();

const optionalSafeMediaUrl = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  safeMediaUrlSchema.nullable().optional()
);

export const updateCatalogOptionsSchema = z.object({
  catalogOptions: z.record(z.string(), z.unknown(), {
    error: 'Se requiere el objeto catalogOptions válido.'
  }),
  syncProducts: z.boolean().optional().default(true),
  applyNewAddonsToAll: z.boolean().optional().default(false)
});

export const createCategorySchema = z.object({
  name: z.string().trim().min(1, 'El nombre de la categoría es obligatorio.').max(120),
  slug: z.string().trim().max(120).optional().default(''),
  sortOrder: z.union([z.coerce.number().int(), z.null()]).optional().default(null)
});

export const updateCategorySchema = z.object({
  name: z.string().trim().min(1, 'El nombre de la categoría no puede estar vacío.').max(120).optional(),
  sortOrder: z.union([z.coerce.number().int(), z.null()]).optional()
});

export const createProductSchema = z.object({
  name: z.string().trim().min(1, 'Nombre, precio y categoría son obligatorios.').max(150),
  description: z.string().trim().max(1000).optional().default(''),
  price: z.coerce
    .number({ error: 'El precio debe ser un número válido.' })
    .finite()
    .min(0, 'El precio no puede ser negativo.'),
  categoryId: z.string().trim().min(1, 'Nombre, precio y categoría son obligatorios.'),
  imageUrl: optionalSafeMediaUrl,
  isFeaturedSlide: z.boolean().optional().default(false),
  isAvailable: z.boolean().optional().default(true),
  allowIngredientSwap: z.boolean().optional().default(true),
  discountBadge: z.string().trim().max(40).nullable().optional().default(''),
  oldPrice: nullableNumberOrString.default(null),
  optionsJson: z.record(z.string(), z.unknown()).nullable().optional().default(null),
  modifierGroupIds: z.array(z.string().trim().min(1)).max(50).optional()
});

export const updateProductSchema = z.object({
  name: z.string().trim().min(1, 'El nombre del producto no puede estar vacío.').max(150).optional(),
  description: z.string().trim().max(1000).optional(),
  price: z.coerce.number().finite().min(0, 'El precio no puede ser negativo.').optional(),
  categoryId: z.string().trim().min(1).optional(),
  imageUrl: optionalSafeMediaUrl,
  isFeaturedSlide: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  allowIngredientSwap: z.boolean().optional(),
  discountBadge: z.string().trim().max(40).nullable().optional(),
  oldPrice: nullableNumberOrString,
  optionsJson: z.record(z.string(), z.unknown()).nullable().optional(),
  modifierGroupIds: z.array(z.string().trim().min(1)).max(50).optional()
});

export const toggleAvailabilitySchema = z.object({
  isAvailable: z.boolean().optional(),
  customPrice: nullableNumberOrString,
  isPaused: z.boolean().optional(),
  branchId: z.string().trim().nullable().optional()
});

export const createModifierOptionSchema = z.object({
  name: z.string().trim().min(1, 'El nombre de la opción es obligatorio.').max(120),
  priceDelta: z.coerce
    .number({ error: 'El precio adicional debe ser un número entero.' })
    .int('El precio adicional debe ser entero en CLP.')
    .min(0, 'El precio adicional no puede ser negativo.')
    .max(500_000, 'El precio adicional excede el límite permitido.')
    .optional()
    .default(0),
  isAvailable: z.boolean().optional().default(true),
  sortOrder: z
    .union([z.coerce.number().int().min(0), z.null()])
    .optional()
    .default(null)
});

export const updateModifierOptionSchema = z.object({
  name: z.string().trim().min(1, 'El nombre de la opción no puede estar vacío.').max(120).optional(),
  priceDelta: z.coerce
    .number({ error: 'El precio adicional debe ser un número entero.' })
    .int('El precio adicional debe ser entero en CLP.')
    .min(0, 'El precio adicional no puede ser negativo.')
    .max(500_000, 'El precio adicional excede el límite permitido.')
    .optional(),
  isAvailable: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).optional()
});

export const createModifierGroupSchema = z
  .object({
    name: z.string().trim().min(1, 'El nombre del grupo de modificadores es obligatorio.').max(120),
    selectionType: z.enum(['SINGLE', 'MULTIPLE']).optional().default('SINGLE'),
    minSelect: z.coerce.number().int().min(0).max(50).optional().default(0),
    maxSelect: z
      .union([z.coerce.number().int().min(1).max(50), z.null()])
      .optional()
      .default(null),
    sortOrder: z
      .union([z.coerce.number().int().min(0), z.null()])
      .optional()
      .default(null),
    options: z.array(createModifierOptionSchema).max(100).optional()
  })
  .superRefine((data, ctx) => {
    const resolvedMax =
      data.maxSelect !== null && data.maxSelect !== undefined
        ? data.maxSelect
        : data.selectionType === 'SINGLE'
          ? 1
          : Math.max(data.minSelect, data.options?.length || 1);

    if (resolvedMax < data.minSelect) {
      ctx.addIssue({
        code: 'custom',
        path: ['maxSelect'],
        message: 'maxSelect no puede ser menor que minSelect.'
      });
    }

    if (data.selectionType === 'SINGLE' && (resolvedMax !== 1 || data.minSelect > 1)) {
      ctx.addIssue({
        code: 'custom',
        path: ['maxSelect'],
        message: 'Un grupo SINGLE debe tener minSelect 0 o 1 y maxSelect igual a 1.'
      });
    }
  });

export const updateModifierGroupSchema = z
  .object({
    name: z.string().trim().min(1, 'El nombre del grupo no puede estar vacío.').max(120).optional(),
    selectionType: z.enum(['SINGLE', 'MULTIPLE']).optional(),
    minSelect: z.coerce.number().int().min(0).max(50).optional(),
    maxSelect: z.coerce.number().int().min(1).max(50).optional(),
    sortOrder: z.coerce.number().int().min(0).optional()
  })
  .superRefine((data, ctx) => {
    if (data.minSelect !== undefined && data.maxSelect !== undefined && data.maxSelect < data.minSelect) {
      ctx.addIssue({
        code: 'custom',
        path: ['maxSelect'],
        message: 'maxSelect no puede ser menor que minSelect.'
      });
    }
    if (
      data.selectionType === 'SINGLE' &&
      ((data.maxSelect !== undefined && data.maxSelect !== 1) ||
        (data.minSelect !== undefined && data.minSelect > 1))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['maxSelect'],
        message: 'Un grupo SINGLE debe tener minSelect 0 o 1 y maxSelect igual a 1.'
      });
    }
  });

export const assignProductModifierGroupsSchema = z
  .object({
    groupIds: z.array(z.string().trim().min(1)).max(50).optional(),
    groups: z
      .array(
        z.object({
          groupId: z.string().trim().min(1),
          sortOrder: z.coerce.number().int().min(0).optional()
        })
      )
      .max(50)
      .optional()
  })
  .superRefine((data, ctx) => {
    if (data.groupIds === undefined && data.groups === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['groupIds'],
        message: 'Debes enviar groupIds o groups para asignar modificadores al producto.'
      });
    }
  });

export const attachProductModifierGroupSchema = z.object({
  sortOrder: z.coerce.number().int().min(0).optional()
});
