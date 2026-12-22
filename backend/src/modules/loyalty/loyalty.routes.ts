import { Router } from 'express';
import { getLoyaltyOverview, approveLoyaltyGrant } from '../../controllers/loyaltyController';
import { verifySession, requireAdmin, adminEmailActionLimiter } from '../auth';
import { validate } from '../../shared/validation/validate';
import { approveLoyaltyGrantSchema } from './loyalty.validation';

export const loyaltyRoutes = Router();

loyaltyRoutes.get('/overview', verifySession, requireAdmin, getLoyaltyOverview);
loyaltyRoutes.post(
  '/grant',
  verifySession,
  requireAdmin,
  adminEmailActionLimiter,
  validate({ body: approveLoyaltyGrantSchema }),
  approveLoyaltyGrant
);
