import { Router } from 'express';
import {
  createCheckoutOrder,
  getMyOrders,
  getOrderById,
  getOrderDtePdf,
  repeatOrder,
  getAdminOrders,
  updateOrderStatusAdmin,
  resendOrderEmailAdmin,
  retryOrderDteAdmin
} from './order.controller';
import { checkStoreOpen } from '../../middlewares/checkStoreOpen';
import {
  verifySession,
  optionalSession,
  requireAdmin,
  requireOperational,
  adminEmailActionLimiter,
  checkoutRateLimiter
} from '../auth';
import { validate } from '../../shared/validation/validate';
import { adminOrdersQuerySchema, checkoutSchema, updateOrderStatusSchema } from './orders.validation';
import { streamOrderEvents } from './orderStream.controller';

export const ordersRoutes = Router();

// Operación Kanban/KDS (STAFF, KDS_OPERATOR, BRANCH_ADMIN en su local; TENANT_ADMIN/PLATFORM_ADMIN global)
ordersRoutes.get(
  '/admin/all',
  verifySession,
  requireOperational,
  validate({ query: adminOrdersQuerySchema }),
  getAdminOrders
);
// M5.2: Server-Sent Events para Kanban/KDS (reemplaza el polling agresivo de 15 s)
ordersRoutes.get('/admin/stream', verifySession, requireOperational, streamOrderEvents);
ordersRoutes.patch(
  '/admin/:id/status',
  verifySession,
  requireOperational,
  validate({ body: updateOrderStatusSchema }),
  updateOrderStatusAdmin
);
ordersRoutes.post(
  '/admin/:id/resend-email',
  verifySession,
  requireOperational,
  adminEmailActionLimiter,
  resendOrderEmailAdmin
);
ordersRoutes.post('/admin/:id/dte/retry', verifySession, requireAdmin, retryOrderDteAdmin);

// Cliente / Invitado
ordersRoutes.post(
  '/checkout',
  checkoutRateLimiter,
  optionalSession,
  checkStoreOpen,
  validate({ body: checkoutSchema }),
  createCheckoutOrder
);
ordersRoutes.get('/my-orders', optionalSession, getMyOrders);
ordersRoutes.get('/:id/dte/pdf', optionalSession, getOrderDtePdf);
ordersRoutes.get('/:id', optionalSession, getOrderById);
ordersRoutes.post('/:id/repeat', optionalSession, repeatOrder);
