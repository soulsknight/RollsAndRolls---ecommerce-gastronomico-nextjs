import { z } from 'zod';

const ASSIGNABLE_INTERNAL_ROLES = ['TENANT_ADMIN', 'BRANCH_ADMIN', 'STAFF', 'KDS_OPERATOR'] as const;

export const createInternalUserSchema = z.object({
  email: z.string().trim().min(1, 'Ingresa un correo corporativo válido.').max(254),
  password: z
    .string({ error: 'La contraseña debe tener al menos 8 caracteres.' })
    .min(8, 'La contraseña debe tener al menos 8 caracteres.')
    .max(100),
  firstName: z.string().trim().max(80).optional().default('Encargado'),
  lastName: z.string().trim().max(80).optional().default('Sucursal'),
  role: z
    .preprocess((v) => {
      if (typeof v !== 'string') return v;
      const upper = v.toUpperCase().trim();
      if (upper === 'SUPER_ADMIN' || upper === 'ADMIN') return 'TENANT_ADMIN';
      return upper;
    }, z.enum(ASSIGNABLE_INTERNAL_ROLES))
    .optional()
    .default('BRANCH_ADMIN'),
  branchId: z
    .preprocess((v) => (v === '' ? null : v), z.string().trim().nullable())
    .optional()
    .default(null)
});

export const resetInternalUserPasswordSchema = z.object({
  newPassword: z
    .string({ error: 'La nueva contraseña debe tener al menos 8 caracteres.' })
    .min(8, 'La nueva contraseña debe tener al menos 8 caracteres.')
    .max(100)
});

export const toggleInternalUserActiveSchema = z.object({
  isActive: z.boolean().optional()
});

export const registerOrderIncidentSchema = z.object({
  note: z
    .string({ error: 'Debes escribir una nota de incidencia.' })
    .trim()
    .min(1, 'Debes escribir una nota de incidencia.')
    .max(500, 'La nota no puede exceder 500 caracteres.')
});
