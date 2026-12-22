import { Router } from 'express';
import {
  listInternalUsers,
  createInternalUser,
  resetInternalUserPassword,
  toggleInternalUserActive,
  getAnalyticsHistory,
  getOrderHistory,
  registerOrderIncident,
  createManualOrder,
  updateManualOrder,
  getEmailSecurityDiagnostics,
  sendTestEmailToAdmin
} from '../../controllers/adminController';
import { loyaltyRoutes } from '../loyalty';
import {
  verifySession,
  requireAdmin,
  requireOperational,
  requireTenantAdmin,
  adminEmailActionLimiter,
  changePasswordRateLimiter
} from '../auth';
import { changeAdminPasswordHandler } from '../auth/auth.controller';
import { changePasswordSchema } from '../auth/auth.validation';
import { listWebhookEventsHandler } from '../payments';
import { integrationsRoutes } from '../tenants/integrations.routes';
import { listWebhookEventsQuerySchema } from '../tenants/integrations.validation';
import { validate } from '../../shared/validation/validate';
import {
  createInternalUserSchema,
  registerOrderIncidentSchema,
  resetInternalUserPasswordSchema,
  toggleInternalUserActiveSchema
} from './admin.validation';

export const adminRoutes = Router();

// Analíticas históricas + Chart.js + AuditLog (Exclusivo BRANCH_ADMIN o TENANT_ADMIN; STAFF/KDS bloqueados)
adminRoutes.get('/analytics/history', verifySession, requireAdmin, getAnalyticsHistory);

// Historial de Compras (Órdenes Finalizadas) + Registro de Incidencias
adminRoutes.get('/orders/history', verifySession, requireAdmin, getOrderHistory);
adminRoutes.post(
  '/orders/:id/incident',
  verifySession,
  requireOperational,
  validate({ body: registerOrderIncidentSchema }),
  registerOrderIncident
);

// Registro de Ventas Externas / Libro Digital (STAFF/KDS/BRANCH_ADMIN en su local)
adminRoutes.post('/orders/manual', verifySession, requireOperational, createManualOrder);

// Edición / corrección de una venta registrada manualmente (Administración)
adminRoutes.put('/orders/:id', verifySession, requireAdmin, updateManualOrder);

// Cambio de contraseña desde panel admin (exige contraseña actual e invalida sesiones activas)
adminRoutes.post(
  '/change-password',
  verifySession,
  requireOperational,
  changePasswordRateLimiter,
  validate({ body: changePasswordSchema }),
  changeAdminPasswordHandler
);

// Fidelización y Beneficios aprobados por Administración
adminRoutes.use('/loyalty', loyaltyRoutes);

// Bóveda de Integraciones AES-256-GCM por Tenant y bitácora WebhookEvent (Exclusivo TENANT_ADMIN)
adminRoutes.use('/integrations', integrationsRoutes);
adminRoutes.get(
  '/webhooks',
  verifySession,
  requireTenantAdmin,
  validate({ query: listWebhookEventsQuerySchema }),
  listWebhookEventsHandler
);

// Gestión de Usuarios Corporativos y Entregabilidad/DNS de Correos (Exclusivo TENANT_ADMIN)
adminRoutes.get('/users', verifySession, requireTenantAdmin, listInternalUsers);
adminRoutes.post(
  '/users',
  verifySession,
  requireTenantAdmin,
  validate({ body: createInternalUserSchema }),
  createInternalUser
);
adminRoutes.patch(
  '/users/:id/reset-password',
  verifySession,
  requireTenantAdmin,
  validate({ body: resetInternalUserPasswordSchema }),
  resetInternalUserPassword
);
adminRoutes.patch(
  '/users/:id/toggle-active',
  verifySession,
  requireTenantAdmin,
  validate({ body: toggleInternalUserActiveSchema }),
  toggleInternalUserActive
);
adminRoutes.get('/email/diagnostics', verifySession, requireTenantAdmin, getEmailSecurityDiagnostics);
adminRoutes.post(
  '/email/test',
  verifySession,
  requireTenantAdmin,
  adminEmailActionLimiter,
  sendTestEmailToAdmin
);
