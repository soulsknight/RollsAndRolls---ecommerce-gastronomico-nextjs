import { z } from 'zod';

const nullableCoord = z.union([z.number().finite(), z.string().trim(), z.null()]).optional();

export const onboardingSchema = z.object({
  firstName: z
    .string()
    .trim()
    .min(1, 'Por favor completa tu Nombre, Teléfono (+56 9...) y Dirección de entrega.')
    .max(80),
  lastName: z.string().trim().max(80).nullable().optional(),
  phone: z
    .string()
    .trim()
    .min(1, 'Por favor completa tu Nombre, Teléfono (+56 9...) y Dirección de entrega.')
    .max(30),
  rut: z.string().trim().max(24).nullable().optional(),
  streetAndNumber: z
    .string()
    .trim()
    .min(1, 'Por favor completa tu Nombre, Teléfono (+56 9...) y Dirección de entrega.')
    .max(200),
  apartmentOrFloor: z.string().trim().max(100).nullable().optional(),
  label: z.string().trim().max(40).optional().default('Casa'),
  deliveryNotes: z.string().trim().max(250).nullable().optional().default(''),
  lat: nullableCoord.default(null),
  lng: nullableCoord.default(null)
});

export const updateProfileSchema = z.object({
  firstName: z.string().trim().min(1, 'Nombre y número de teléfono son obligatorios.').max(80),
  lastName: z.string().trim().max(80).nullable().optional(),
  phone: z.string().trim().min(1, 'Nombre y número de teléfono son obligatorios.').max(30),
  rut: z.string().trim().max(24).nullable().optional(),
  gender: z.string().trim().max(40).nullable().optional(),
  birthDate: z.string().trim().max(40).nullable().optional(),
  marketingOptIn: z.boolean().optional()
});

export const addAddressSchema = z.object({
  label: z.string().trim().max(40).optional().default('Casa'),
  streetAndNumber: z.string().trim().min(1, 'La calle y número son obligatorios.').max(200),
  apartmentOrFloor: z.string().trim().max(100).nullable().optional().default(''),
  deliveryNotes: z.string().trim().max(250).nullable().optional().default(''),
  lat: nullableCoord.default(null),
  lng: nullableCoord.default(null),
  isDefault: z.boolean().optional().default(true)
});

export const redeemCouponSchema = z.object({
  code: z.string().trim().min(1, 'Ingresa un código promocional válido.').max(64)
});

export const updateMarketingConsentSchema = z.object({
  marketingOptIn: z.boolean({
    error: 'Debes indicar marketingOptIn como valor booleano (true o false).'
  })
});

export const deleteAccountSchema = z.object({
  confirmPhrase: z
    .string({ error: 'Para confirmar la eliminación irreversible, escribe exactamente: ELIMINAR MI CUENTA.' })
    .trim()
    .min(1, 'Para confirmar la eliminación irreversible, escribe exactamente: ELIMINAR MI CUENTA.')
});
