import type { Request } from 'express';
import { isBranchScopedRole, isTenantAdminRole } from '../auth/rbac';

const { computeGuestToken } = require('../../config/orderToken') as {
  computeGuestToken: (orderId: string) => string;
};

export interface AccessibleOrder {
  id: string;
  tenantId?: string | null;
  userId?: string | null;
  branchId?: string | null;
}

/**
 * H-06 (mitigación IDOR) + aislamiento multi-tenant: valida si la petición puede acceder a la orden.
 * - Una orden de otro tenant jamás es accesible, sin importar rol o token.
 * - TENANT_ADMIN / PLATFORM_ADMIN: acceso global dentro del tenant.
 * - Roles de sucursal (BRANCH_ADMIN/STAFF/KDS_OPERATOR): solo órdenes de su `branchId`.
 * - Cliente registrado: exige `req.user.id === order.userId`.
 * - Pedido de invitado (`userId` null): exige `guestToken` HMAC válido (query, body o header).
 */
export function canAccessOrder(req: Request, order: AccessibleOrder): boolean {
  if (req.tenantId && order.tenantId && order.tenantId !== req.tenantId) {
    return false;
  }

  const user = req.user;
  if (user) {
    if (isTenantAdminRole(user.role)) return true;
    if (isBranchScopedRole(user.role) && order.branchId && order.branchId === user.branchId) return true;
    if (order.userId && String(order.userId) === String(user.id)) return true;
  }

  if (!order.userId) {
    const rawToken = req.query?.guestToken || req.body?.guestToken || req.headers['x-guest-token'] || '';
    if (typeof rawToken === 'string' && rawToken.length > 0 && computeGuestToken(order.id) === rawToken) {
      return true;
    }
  }

  return false;
}

/**
 * H-06: parsea el parámetro `ids` de my-orders admitiendo entradas `orderId:guestToken`.
 * Solo se aceptan los IDs cuyo token HMAC coincide; los ID sueltos se ignoran.
 */
export function parseValidatedGuestOrderIds(rawIds: unknown): string[] {
  if (!rawIds) return [];
  return String(rawIds)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const separatorIdx = entry.indexOf(':');
      return {
        id: separatorIdx === -1 ? entry : entry.slice(0, separatorIdx),
        token: separatorIdx === -1 ? '' : entry.slice(separatorIdx + 1)
      };
    })
    .filter((e) => e.id && e.token && computeGuestToken(e.id) === e.token)
    .map((e) => e.id);
}
