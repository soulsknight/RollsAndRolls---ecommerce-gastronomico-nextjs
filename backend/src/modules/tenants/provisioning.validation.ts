import { z } from 'zod';
import { isValidChileanRut, normalizeChileanRut } from '../payments/dte/dteUtils';

const { validateAndNormalizeEmail } = require('../../config/emailSecurity') as {
  validateAndNormalizeEmail: (raw: unknown) => { valid: boolean; email: string; reason?: string };
};

export const PLAN_CODES = ['BASE', 'PRO'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

/** Slugs que chocarían con rutas o subdominios de plataforma. */
export const RESERVED_SLUGS: readonly string[] = [
  'platform',
  'admin',
  'api',
  'www',
  'app',
  'static',
  'assets'
];

const HOSTNAME_REGEX =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;

const trimmed = (max: number) => z.string().trim().min(1).max(max);

const emailSchema = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const check = validateAndNormalizeEmail(value);
    if (!check.valid) {
      ctx.addIssue({ code: 'custom', message: check.reason || 'Correo electrónico inválido.' });
      return z.NEVER;
    }
    return check.email;
  });

const branchSchema = z
  .object({
    name: trimmed(120),
    address: trimmed(200),
    commune: trimmed(80),
    phone: trimmed(30),
    whatsapp: trimmed(30),
    mapsUrl: z.string().trim().max(500).optional(),
    scheduleText: z.string().trim().max(200).optional()
  })
  .strict();

export const provisionTenantSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(
        /^[a-z0-9]+(-[a-z0-9]+)*$/,
        'Solo minúsculas, números y guiones (sin guiones al inicio, final ni dobles).'
      )
      .min(3)
      .max(40)
      .refine((slug) => !RESERVED_SLUGS.includes(slug), 'El slug es una palabra reservada.'),
    name: trimmed(120),
    legalName: trimmed(160).optional(),
    rut: z
      .string()
      .trim()
      .refine((rut) => isValidChileanRut(rut), 'RUT chileno inválido.')
      .transform((rut) => normalizeChileanRut(rut))
      .optional(),
    plan: z.enum(PLAN_CODES).default('BASE'),
    domain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(HOSTNAME_REGEX, 'Dominio inválido: solo el host, sin esquema, puerto ni ruta.')
      .optional(),
    admin: z
      .object({
        email: emailSchema,
        firstName: trimmed(60),
        lastName: trimmed(60).optional()
      })
      .strict(),
    branch: branchSchema
  })
  .strict();

export type ProvisionTenantInput = z.input<typeof provisionTenantSchema>;
export type ProvisionTenantData = z.output<typeof provisionTenantSchema>;
