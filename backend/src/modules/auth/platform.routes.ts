import { Router } from 'express';
import { requirePlatformAdmin } from './requireAdmin';
import { verifySession } from './verifySession';

export const platformRoutes = Router();

platformRoutes.use(verifySession, requirePlatformAdmin);

platformRoutes.get('/me', (req, res) => {
  res.json({
    authenticated: true,
    scope: 'PLATFORM',
    user: req.user
  });
});
