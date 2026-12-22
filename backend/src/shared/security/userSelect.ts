/**
 * Proyecciones públicas centralizadas para User (AUD-25 + IAM M2).
 * Garantiza que passwordHash, failedLoginAttempts, lockedUntil y tokenVersion jamás se expongan en respuestas JSON.
 */
export const USER_PUBLIC_SELECT = {
  id: true,
  tenantId: true,
  email: true,
  googleId: true,
  emailVerified: true,
  emailVerifiedAt: true,
  firstName: true,
  lastName: true,
  phone: true,
  rut: true,
  gender: true,
  birthDate: true,
  marketingOptIn: true,
  marketingOptInAt: true,
  marketingOptOutAt: true,
  privacyConsentVersion: true,
  deletedAt: true,
  role: true,
  branchId: true,
  isActive: true,
  mustChangePassword: true,
  createdAt: true
} as const;

export const userPublicSelect = USER_PUBLIC_SELECT;

export const USER_SUMMARY_SELECT = {
  id: true,
  tenantId: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  branchId: true,
  isActive: true
} as const;

export function sanitizeUser<T extends Record<string, unknown>>(
  user: T | null | undefined
): Omit<T, 'passwordHash' | 'failedLoginAttempts' | 'lockedUntil' | 'tokenVersion'> | null {
  if (!user || typeof user !== 'object') return null;
  const {
    passwordHash: _omittedPassword,
    failedLoginAttempts: _omittedAttempts,
    lockedUntil: _omittedLocked,
    tokenVersion: _omittedTokenVersion,
    ...safeUser
  } = user as T & {
    passwordHash?: unknown;
    failedLoginAttempts?: unknown;
    lockedUntil?: unknown;
    tokenVersion?: unknown;
  };
  return safeUser;
}
