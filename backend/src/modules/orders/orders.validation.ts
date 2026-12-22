import { z } from 'zod';

const checkoutItemSchema = z.object({
  productId: z.string().trim().min(1, 'Producto inválido en el carrito.'),
  quantity: z
    .number({ error: 'La cantidad debe ser un número entero.' })
    .int('La cantidad debe ser un número entero.')
    .min(1, 'La cantidad mínima por producto es 1.')
    .max(50, 'La cantidad máxima por producto es 50.'),
  selectedFillings: z.array(z.unknown()).optional(),
  selectedAddons: z.array(z.unknown()).optional(),
  rollBreakdown: z.array(z.unknown()).optional(),
  includedExtras: z.array(z.unknown()).optional(),
  // M4: modificadores genéricos N:M. Solo viajan IDs; el precio siempre se recalcula en servidor.
  selectedModifiers: z
    .array(
      z.object({
        groupId: z.string().trim().min(1).max(64),
        optionIds: z.array(z.string().trim().min(1).max(64)).max(50)
      })
    )
    .max(30)
    .optional(),
  notes: z.string().max(250).optional()
});

const checkoutAddressSchema = z.object({
  label: z.string().max(60).optional(),
  streetAndNumber: z.string().max(200).optional(),
  apartmentOrFloor: z.string().max(100).optional(),
  deliveryNotes: z.string().max(250).optional(),
  commune: z.string().max(100).optional(),
  lat: z.union([z.number().finite(), z.string().trim(), z.null()]).optional(),
  lng: z.union([z.number().finite(), z.string().trim(), z.null()]).optional(),
  customerName: z.string().max(120).optional(),
  customerPhone: z.string().max(40).optional(),
  customerEmail: z.string().max(254).optional(),
  customerDocument: z.string().max(30).optional()
});

export const checkoutSchema = z.object({
  items: z.array(checkoutItemSchema, { error: 'Tu carrito está vacío.' }).min(1, 'Tu carrito está vacío.'),
  deliveryType: z
    .preprocess((v) => (typeof v === 'string' ? v.toUpperCase().trim() : v), z.enum(['DELIVERY', 'PICKUP']))
    .optional()
    .default('DELIVERY'),
  branchId: z
    .preprocess((v) => (v === '' ? null : v), z.string().trim().min(1).nullable())
    .optional()
    .default(null),
  address: checkoutAddressSchema.optional().default({}),
  customerNotes: z.string().max(500).nullable().optional().default(''),
  couponCode: z.string().trim().max(64).nullable().optional().default(''),
  paymentMethod: z
    .preprocess(
      (v) => (typeof v === 'string' ? v.toUpperCase().trim() : v),
      z.enum(['MERCADOPAGO', 'TRANSBANK'])
    )
    .optional()
    .default('MERCADOPAGO'),
  dteType: z
    .preprocess((v) => (typeof v === 'string' ? v.toUpperCase().trim() : v), z.enum(['BOLETA', 'FACTURA']))
    .optional()
    .default('BOLETA'),
  billing: z.record(z.string(), z.unknown()).nullable().optional().default(null),
  acceptedTerms: z.literal(true, {
    error:
      'Debes aceptar los Términos y condiciones y la Política de privacidad antes de confirmar tu compra.'
  }),
  acceptedPrivacy: z.literal(true, {
    error:
      'Debes aceptar los Términos y condiciones y la Política de privacidad antes de confirmar tu compra.'
  }),
  acceptedPolicies: z.boolean().optional().default(false)
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;

export const updateOrderStatusSchema = z
  .object({
    orderStatus: z
      .preprocess(
        (v) => (typeof v === 'string' ? v.toUpperCase().trim() : v),
        z.enum(['RECEIVED', 'COOKING', 'READY', 'ON_WAY', 'DELIVERED', 'CANCELLED'])
      )
      .optional(),
    paymentStatus: z
      .preprocess(
        (v) => (typeof v === 'string' ? v.toUpperCase().trim() : v),
        z.enum(['PENDING', 'PAID', 'FAILED'])
      )
      .optional(),
    version: z
      .preprocess(
        (v) => (v === '' || v === null || v === undefined ? null : v),
        z.number().int('El campo version debe ser un entero positivo.').min(1).nullable()
      )
      .optional()
  })
  .refine((data) => data.orderStatus !== undefined || data.paymentStatus !== undefined, {
    message: 'Debes indicar orderStatus o paymentStatus para actualizar el pedido.'
  });

export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;

const dayKey = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Las fechas deben tener formato YYYY-MM-DD.');

/** Query del listado Kanban/KDS: ventana de fechas + paginación obligatoria con tope. */
export const adminOrdersQuerySchema = z.object({
  branchId: z.string().trim().max(64).optional(),
  dateFrom: dayKey.optional(),
  dateTo: dayKey.optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

export type AdminOrdersQuery = z.infer<typeof adminOrdersQuerySchema>;
