import { z } from 'zod';
import { safeMediaUrlSchema } from '../../shared/security/mediaUrl';

const nullableCoord = z.union([z.number().finite(), z.string().trim(), z.null()]).optional();

const optionalSafeMediaUrl = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  safeMediaUrlSchema.nullable().optional()
);

const enabledModulesPatchSchema = z
  .object({
    delivery: z.boolean().optional(),
    pickup: z.boolean().optional(),
    mercadopago: z.boolean().optional(),
    transbank: z.boolean().optional(),
    cash: z.boolean().optional(),
    transfer: z.boolean().optional(),
    dteSii: z.boolean().optional(),
    loyalty: z.boolean().optional(),
    customBuilder: z.boolean().optional(),
    manualPos: z.boolean().optional(),
    kds: z.boolean().optional(),
    multiLang: z.boolean().optional(),
    defaultLocale: z.enum(['es', 'en', 'pt', 'ht']).optional(),
    supportedLocales: z
      .array(z.enum(['es', 'en', 'pt', 'ht']))
      .min(1)
      .max(4)
      .optional()
  })
  .strict();

export const deliveryQuoteSchema = z.object({
  branchId: z.string().trim().nullable().optional(),
  lat: nullableCoord,
  lng: nullableCoord,
  destinationLat: nullableCoord,
  destinationLng: nullableCoord
});

export const validateCouponSchema = z.object({
  code: z.string().trim().min(1, 'Ingresa un código de cupón.').max(64),
  subtotal: z.coerce.number().finite().min(0).optional()
});

export const updateStoreSettingsSchema = z.object({
  branchId: z.string().trim().nullable().optional(),
  isManuallyPaused: z.boolean().optional(),
  isOpen: z.boolean().optional(),
  openTime: z.string().trim().max(10).optional(),
  closeTime: z.string().trim().max(10).optional(),
  deliveryFixedPrice: z.coerce.number().finite().min(0).optional(),
  weatherSurchargeActive: z.boolean().optional(),
  weatherSurchargeAmount: z.coerce.number().finite().min(0).optional(),
  junaebAcceptedText: z.string().trim().max(1000).optional(),
  logoUrl: optionalSafeMediaUrl,
  faviconUrl: optionalSafeMediaUrl,
  colorsJson: z
    .record(
      z.string().trim().min(1).max(40),
      z
        .string()
        .trim()
        .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, 'Color hexadecimal inválido.')
    )
    .optional(),
  fontFamily: z.string().trim().min(1).max(80).optional(),
  enabledModulesJson: enabledModulesPatchSchema.optional()
});

export const createBranchSchema = z.object({
  name: z.string().trim().min(1, 'Nombre, dirección y comuna son obligatorios.').max(120),
  address: z.string().trim().min(1, 'Nombre, dirección y comuna son obligatorios.').max(200),
  commune: z.string().trim().min(1, 'Nombre, dirección y comuna son obligatorios.').max(100),
  phone: z.string().trim().max(30).optional(),
  whatsapp: z.string().trim().max(30).optional(),
  scheduleText: z.string().trim().max(200).optional(),
  weeklyAvailability: z.string().trim().max(120).optional(),
  mapsUrl: z.string().trim().max(500).optional(),
  lat: nullableCoord.default(null),
  lng: nullableCoord.default(null),
  deliveryBaseFee: z.coerce.number().finite().min(0).optional(),
  deliveryBaseRadiusKm: z.coerce.number().finite().min(0.5).max(30).optional(),
  deliveryExtraPerKm: z.coerce.number().finite().min(0).optional(),
  deliveryMaxRadiusKm: z.coerce.number().finite().min(0.5).max(50).optional(),
  isOpen: z.boolean().optional().default(true)
});

export const updateBranchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  address: z.string().trim().min(1).max(200).optional(),
  commune: z.string().trim().min(1).max(100).optional(),
  phone: z.string().trim().max(30).optional(),
  whatsapp: z.string().trim().max(30).optional(),
  scheduleText: z.string().trim().max(200).optional(),
  weeklyAvailability: z.string().trim().max(120).optional(),
  mapsUrl: z.string().trim().max(500).optional(),
  lat: nullableCoord,
  lng: nullableCoord,
  isOpen: z.boolean().optional()
});

export const updateBranchDeliveryConfigSchema = z.object({
  deliveryBaseFee: z.coerce.number().finite().min(0).optional(),
  deliveryBaseRadiusKm: z.coerce.number().finite().optional(),
  deliveryExtraPerKm: z.coerce.number().finite().min(0).optional(),
  deliveryMaxRadiusKm: z.coerce.number().finite().optional(),
  weatherSurchargeActive: z.boolean().optional(),
  weatherSurchargeAmount: z.coerce.number().finite().min(0).optional()
});

export const createCouponSchema = z.object({
  code: z.string().trim().min(1, 'Código y valor de descuento son obligatorios.').max(64),
  description: z.string().trim().max(250).optional().default(''),
  discountType: z
    .preprocess((v) => (typeof v === 'string' ? v.toUpperCase().trim() : v), z.enum(['PERCENT', 'FIXED']))
    .optional()
    .default('PERCENT'),
  discountValue: z.coerce
    .number({ error: 'Código y valor de descuento son obligatorios.' })
    .finite()
    .int('El valor de descuento debe ser entero.')
    .positive('El valor de descuento debe ser mayor a cero.'),
  minOrderAmount: z
    .preprocess(
      (v) => (v === '' || v === null || v === undefined ? null : Number(v)),
      z.number().finite().int('El monto mínimo debe ser un entero en CLP.').min(0).nullable()
    )
    .optional()
    .default(null),
  maxUses: z
    .preprocess(
      (v) => (v === '' || v === null || v === undefined ? null : Number(v)),
      z.number().finite().int('El límite de usos debe ser entero.').min(1).nullable()
    )
    .optional()
    .default(null),
  expiresAt: z.string().trim().nullable().optional().default(null)
});

export const saveFaqsSchema = z.object({
  faqs: z.array(z.record(z.string(), z.unknown()), {
    error: 'Se requiere un listado válido de preguntas frecuentes.'
  })
});

export const savePoliciesSchema = z.object({
  policies: z.array(z.record(z.string(), z.unknown()), {
    error: 'Se requiere un listado válido de políticas y términos.'
  })
});
