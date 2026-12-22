import type { NextFunction, Request, Response } from 'express';
import type { CanonicalRole } from '../../shared/types';
import {
  ADMIN_PANEL_ROLES,
  INTERNAL_ROLES,
  TENANT_ADMIN_ROLES,
  isBranchScopedRole,
  isSuperAdminRole,
  normalizeRole
} from './rbac';

export { isSuperAdminRole };

export interface RequireRolesOptions {
  enforceBranchScope?: boolean;
  deniedMessage?: string;
}

/**
 * Middleware parametrizado de RBAC y aislamiento por sucursal.
 * - Normaliza alias legacy (SUPER_ADMIN/ADMIN -> TENANT_ADMIN).
 * - Exige e inyecta `req.enforcedBranchId` para roles operativos de sucursal
 *   (`BRANCH_ADMIN`, `STAFF`, `KDS_OPERATOR`).
 */
export function requireRoles(allowedRoles: readonly CanonicalRole[], options: RequireRolesOptions = {}) {
  const enforceBranchScope = options.enforceBranchScope ?? true;

  return function roleGuard(req: Request, res: Response, next: NextFunction): void {
    if (!req.user) {
      res.status(401).json({
        error: 'Debes iniciar sesión para acceder a este recurso.',
        code: 'UNAUTHORIZED'
      });
      return;
    }

    const role = normalizeRole(req.user.role);
    if (!allowedRoles.includes(role)) {
      res.status(403).json({
        error: options.deniedMessage || 'Acceso denegado. No tienes permisos suficientes para esta acción.',
        code: 'FORBIDDEN'
      });
      return;
    }

    if (enforceBranchScope && isBranchScopedRole(role)) {
      if (!req.user.branchId) {
        res.status(403).json({
          error: 'Tu cuenta operativa no tiene una sucursal asignada.',
          code: 'BRANCH_REQUIRED'
        });
        return;
      }
      req.enforcedBranchId = req.user.branchId;
      (req.query as Record<string, unknown>).branchId = req.user.branchId;
    } else {
      req.enforcedBranchId = null;
    }

    next();
  };
}

export const requirePlatformAdmin = requireRoles(['PLATFORM_ADMIN'], {
  enforceBranchScope: false,
  deniedMessage: 'Acceso exclusivo para PLATFORM_ADMIN.'
});

export const requireTenantAdmin = requireRoles(TENANT_ADMIN_ROLES, {
  enforceBranchScope: false,
  deniedMessage: 'Acceso exclusivo para TENANT_ADMIN.'
});

export const requireSuperAdmin = requireTenantAdmin;

export const requireAdmin = requireRoles(ADMIN_PANEL_ROLES, {
  enforceBranchScope: true,
  deniedMessage: 'Acceso denegado. Se requiere rol de Administrador de Sucursal o Administrador del Tenant.'
});

export const requireOperational = requireRoles(INTERNAL_ROLES, {
  enforceBranchScope: true,
  deniedMessage: 'Acceso denegado. Se requiere cuenta operativa o administrativa del local.'
});
