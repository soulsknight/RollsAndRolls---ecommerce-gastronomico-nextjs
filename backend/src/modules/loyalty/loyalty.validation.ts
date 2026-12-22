import { z } from 'zod';

export const approveLoyaltyGrantSchema = z.object({
  userId: z
    .string()
    .trim()
    .min(1, 'Debes indicar userId y un tipo de beneficio válido (BIRTHDAY o FREQUENT_CUSTOMER).'),
  grantType: z.preprocess(
    (v) => (typeof v === 'string' ? v.toUpperCase().trim() : v),
    z.enum(['BIRTHDAY', 'FREQUENT_CUSTOMER'], {
      error: 'Debes indicar userId y un tipo de beneficio válido (BIRTHDAY o FREQUENT_CUSTOMER).'
    })
  ),
  discountType: z
    .preprocess((v) => (typeof v === 'string' ? v.toUpperCase().trim() : v), z.enum(['PERCENT', 'FIXED']))
    .optional()
    .default('PERCENT'),
  discountValue: z.coerce.number().finite().positive().optional(),
  expiresInDays: z.coerce.number().finite().min(1).max(90).optional().default(14),
  adminNote: z.string().max(200).optional().default(''),
  sendEmail: z.boolean().optional().default(true),
  branchId: z.string().trim().nullable().optional().default(null)
});
