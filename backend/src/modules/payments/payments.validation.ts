import { z } from 'zod';

export const confirmMercadoPagoReturnSchema = z
  .object({
    orderId: z.string().trim().min(1, 'orderId requerido'),
    paymentId: z.union([z.string().trim(), z.number()]).optional(),
    mpOrderId: z.string().trim().optional()
  })
  .strict();

export const webhookTenantParamSchema = z
  .object({
    tenantId: z.string().trim().min(1, 'tenantId requerido').max(120)
  })
  .strict();
