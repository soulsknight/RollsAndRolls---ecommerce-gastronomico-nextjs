import { z } from 'zod';

export const createSupportTicketSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, 'Por favor completa todos los campos obligatorios del formulario de contacto.')
    .max(120),
  branchId: z
    .preprocess((v) => (v === '' ? null : v), z.string().trim().nullable())
    .optional()
    .default(null),
  firstName: z
    .string()
    .trim()
    .min(1, 'Por favor completa todos los campos obligatorios del formulario de contacto.')
    .max(80),
  lastName: z.string().trim().max(80).optional().default(''),
  phone: z
    .string()
    .trim()
    .min(1, 'Por favor completa todos los campos obligatorios del formulario de contacto.')
    .max(40),
  email: z
    .string()
    .trim()
    .min(1, 'Por favor completa todos los campos obligatorios del formulario de contacto.')
    .max(254),
  orderOrigin: z.string().trim().max(60).optional().default('Despacho'),
  message: z
    .string()
    .trim()
    .min(1, 'Por favor completa todos los campos obligatorios del formulario de contacto.')
    .max(2000),
  turnstileToken: z.string().optional().default(''),
  'cf-turnstile-response': z.string().optional()
});
