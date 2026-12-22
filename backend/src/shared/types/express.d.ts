import type { TenantPrismaClient } from '../../config/tenantPrisma';
import type { AuthUser, ResolvedTenant } from './index';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser | null;
      enforcedBranchId?: string | null;
      storeStatus?: Record<string, unknown>;
      tenant?: ResolvedTenant;
      tenantId?: string;
      prisma?: TenantPrismaClient;
      rawBody?: Buffer;
    }
  }
}

export {};
