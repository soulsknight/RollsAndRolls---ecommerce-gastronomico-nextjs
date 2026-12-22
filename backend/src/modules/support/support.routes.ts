import { Router } from 'express';
import { createSupportTicket, getSupportTickets } from '../../controllers/supportController';
import { verifySession, optionalSession, requireAdmin, supportTicketRateLimiter } from '../auth';
import { validate } from '../../shared/validation/validate';
import { createSupportTicketSchema } from './support.validation';

export const supportRoutes = Router();

supportRoutes.post(
  '/',
  supportTicketRateLimiter,
  optionalSession,
  validate({ body: createSupportTicketSchema }),
  createSupportTicket
);
supportRoutes.get('/', verifySession, requireAdmin, getSupportTickets);
