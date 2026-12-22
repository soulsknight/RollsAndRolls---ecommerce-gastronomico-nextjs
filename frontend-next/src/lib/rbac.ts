import type { CanonicalRole, EnabledModules } from '@/types/api';

export type AdminRouteKey =
  | 'kanban'
  | 'kds'
  | 'productos'
  | 'sucursales'
  | 'cupones'
  | 'clientes'
  | 'configuracion'
  | 'historial'
  | 'analiticas'
  | 'ventas-manuales';

const CANONICAL_ROLES = new Set<CanonicalRole>([
  'PLATFORM_ADMIN',
  'TENANT_ADMIN',
  'BRANCH_ADMIN',
  'STAFF',
  'KDS_OPERATOR',
  'CLIENT'
]);

const OPERATIONAL_ROLES = new Set<CanonicalRole>([
  'PLATFORM_ADMIN',
  'TENANT_ADMIN',
  'BRANCH_ADMIN',
  'STAFF',
  'KDS_OPERATOR'
]);

const ADMIN_PANEL_ROLES = new Set<CanonicalRole>(['PLATFORM_ADMIN', 'TENANT_ADMIN', 'BRANCH_ADMIN']);
const TENANT_ADMIN_ROLES = new Set<CanonicalRole>(['PLATFORM_ADMIN', 'TENANT_ADMIN']);
const BRANCH_SCOPED_ROLES = new Set<CanonicalRole>(['BRANCH_ADMIN', 'STAFF', 'KDS_OPERATOR']);

export function normalizeRole(role: unknown): CanonicalRole {
  if (typeof role !== 'string') {
    return 'CLIENT';
  }
  const upper = role.trim().toUpperCase();
  if (upper === 'SUPER_ADMIN' || upper === 'ADMIN') {
    return 'TENANT_ADMIN';
  }
  if (CANONICAL_ROLES.has(upper as CanonicalRole)) {
    return upper as CanonicalRole;
  }
  return 'CLIENT';
}

export function hasOperationalAccess(role: unknown): boolean {
  return OPERATIONAL_ROLES.has(normalizeRole(role));
}

export function hasAdminPanelAccess(role: unknown): boolean {
  return ADMIN_PANEL_ROLES.has(normalizeRole(role));
}

export function isTenantAdmin(role: unknown): boolean {
  return TENANT_ADMIN_ROLES.has(normalizeRole(role));
}

export function isBranchScoped(role: unknown): boolean {
  return BRANCH_SCOPED_ROLES.has(normalizeRole(role));
}

export function canAccessAdminRoute(
  role: unknown,
  enabledModules: EnabledModules | null | undefined,
  routeKey: AdminRouteKey
): boolean {
  const canonical = normalizeRole(role);
  if (!OPERATIONAL_ROLES.has(canonical)) {
    return false;
  }

  switch (routeKey) {
    case 'kds':
      return enabledModules?.kds !== false;
    case 'ventas-manuales':
      return enabledModules?.manualPos !== false;
    case 'kanban':
      return true;
    case 'productos':
    case 'sucursales':
    case 'cupones':
    case 'clientes':
    case 'historial':
    case 'analiticas':
    case 'configuracion':
      return ADMIN_PANEL_ROLES.has(canonical);
    default:
      return false;
  }
}

export function getDefaultAdminRoute(role: unknown, enabledModules?: EnabledModules | null): string {
  const canonical = normalizeRole(role);
  if (canonical === 'KDS_OPERATOR' && enabledModules?.kds !== false) {
    return '/admin/kds';
  }
  return '/admin/kanban';
}
