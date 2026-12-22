import type { CanonicalRole } from '../../shared/types';

export const CANONICAL_ROLES: readonly CanonicalRole[] = [
  'PLATFORM_ADMIN',
  'TENANT_ADMIN',
  'BRANCH_ADMIN',
  'STAFF',
  'KDS_OPERATOR',
  'CLIENT'
] as const;

export const INTERNAL_ROLES: readonly CanonicalRole[] = [
  'PLATFORM_ADMIN',
  'TENANT_ADMIN',
  'BRANCH_ADMIN',
  'STAFF',
  'KDS_OPERATOR'
] as const;

export const ADMIN_PANEL_ROLES: readonly CanonicalRole[] = [
  'PLATFORM_ADMIN',
  'TENANT_ADMIN',
  'BRANCH_ADMIN'
] as const;

export const TENANT_ADMIN_ROLES: readonly CanonicalRole[] = ['PLATFORM_ADMIN', 'TENANT_ADMIN'] as const;

export const BRANCH_SCOPED_ROLES: readonly CanonicalRole[] = [
  'BRANCH_ADMIN',
  'STAFF',
  'KDS_OPERATOR'
] as const;

const CANONICAL_ROLE_SET = new Set<string>(CANONICAL_ROLES);
const INTERNAL_ROLE_SET = new Set<string>(INTERNAL_ROLES);
const ADMIN_PANEL_ROLE_SET = new Set<string>(ADMIN_PANEL_ROLES);
const TENANT_ADMIN_ROLE_SET = new Set<string>(TENANT_ADMIN_ROLES);
const BRANCH_SCOPED_ROLE_SET = new Set<string>(BRANCH_SCOPED_ROLES);

export function normalizeRole(role: unknown): CanonicalRole {
  const upper = String(role || '')
    .trim()
    .toUpperCase();

  if (upper === 'SUPER_ADMIN' || upper === 'ADMIN') {
    return 'TENANT_ADMIN';
  }
  if (CANONICAL_ROLE_SET.has(upper)) {
    return upper as CanonicalRole;
  }
  return 'CLIENT';
}

export function isPlatformAdminRole(role: unknown): boolean {
  return normalizeRole(role) === 'PLATFORM_ADMIN';
}

export function isTenantAdminRole(role: unknown): boolean {
  return TENANT_ADMIN_ROLE_SET.has(normalizeRole(role));
}

export function isSuperAdminRole(role: unknown): boolean {
  return isTenantAdminRole(role);
}

export function isAdminPanelRole(role: unknown): boolean {
  return ADMIN_PANEL_ROLE_SET.has(normalizeRole(role));
}

export function isOperationalRole(role: unknown): boolean {
  return INTERNAL_ROLE_SET.has(normalizeRole(role));
}

export function isInternalRole(role: unknown): boolean {
  return INTERNAL_ROLE_SET.has(normalizeRole(role));
}

export function isBranchScopedRole(role: unknown): boolean {
  return BRANCH_SCOPED_ROLE_SET.has(normalizeRole(role));
}
