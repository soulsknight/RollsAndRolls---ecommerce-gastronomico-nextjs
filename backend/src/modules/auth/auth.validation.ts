import { z } from 'zod';

export const strongPasswordSchema = z
  .string({ error: 'La contraseña debe tener entre 8 y 100 caracteres.' })
  .min(8, 'La contraseña debe tener al menos 8 caracteres.')
  .max(100, 'La contraseña no puede superar los 100 caracteres.')
  .refine((val) => /[A-Z]/.test(val) && /[a-z]/.test(val) && /\d/.test(val), {
    message: 'La contraseña debe incluir al menos una mayúscula, una minúscula y un número.'
  });

export const registerSchema = z.object({
  firstName: z.string().trim().min(1, 'Ingresa tu nombre (mínimo 2 caracteres).').max(120),
  lastName: z.string().trim().max(120).optional().default(''),
  email: z.string().trim().min(1, 'El correo electrónico es obligatorio.').max(254),
  password: z
    .string({ error: 'La contraseña debe tener entre 8 y 100 caracteres.' })
    .min(8, 'La contraseña debe tener entre 8 y 100 caracteres.')
    .max(100, 'La contraseña debe tener entre 8 y 100 caracteres.'),
  turnstileToken: z.string().optional().default(''),
  'cf-turnstile-response': z.string().optional(),
  marketingOptIn: z.boolean().optional().default(false)
});

export const loginSchema = z.object({
  email: z.string().trim().min(1, 'Ingresa un correo electrónico y contraseña válidos.').max(254),
  password: z.string().min(1, 'Ingresa un correo electrónico y contraseña válidos.').max(200),
  turnstileToken: z.string().optional().default(''),
  'cf-turnstile-response': z.string().optional()
});

export const adminLoginSchema = z.object({
  email: z.string().trim().min(1, 'Ingresa tu correo corporativo y contraseña.').max(254),
  password: z.string().min(1, 'Ingresa tu correo corporativo y contraseña.').max(200),
  turnstileToken: z.string().optional().default(''),
  'cf-turnstile-response': z.string().optional()
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().min(1, 'El correo corporativo es obligatorio.').max(254),
  turnstileToken: z.string().optional().default(''),
  'cf-turnstile-response': z.string().optional()
});

export const resetPasswordSchema = z.object({
  token: z
    .string({ error: 'El token de recuperación es obligatorio.' })
    .trim()
    .min(32, 'Token de recuperación inválido.')
    .max(256, 'Token de recuperación inválido.'),
  newPassword: strongPasswordSchema
});

export const changePasswordSchema = z.object({
  currentPassword: z
    .string({ error: 'Debes ingresar tu contraseña actual.' })
    .min(1, 'Debes ingresar tu contraseña actual.')
    .max(200),
  newPassword: strongPasswordSchema
});
