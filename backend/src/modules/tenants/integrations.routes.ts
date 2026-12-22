import { Router } from 'express';
import { requireTenantAdmin } from '../auth/requireAdmin';
import { verifySession } from '../auth/verifySession';
import { validate } from '../../shared/validation/validate';
import {
  deleteIntegrationHandler,
  getIntegrationByProviderHandler,
  listIntegrationsHandler,
  upsertIntegrationHandler
} from './integrations.controller';
import {
  getIntegrationQuerySchema,
  integrationIdParamSchema,
  integrationProviderParamSchema,
  listIntegrationsQuerySchema,
  upsertIntegrationBodySchema
} from './integrations.validation';

export const integrationsRoutes = Router();

integrationsRoutes.use(verifySession, requireTenantAdmin);

integrationsRoutes.get('/', validate({ query: listIntegrationsQuerySchema }), listIntegrationsHandler);
integrationsRoutes.get(
  '/:provider',
  validate({ params: integrationProviderParamSchema, query: getIntegrationQuerySchema }),
  getIntegrationByProviderHandler
);
integrationsRoutes.put(
  '/:provider',
  validate({ params: integrationProviderParamSchema, body: upsertIntegrationBodySchema }),
  upsertIntegrationHandler
);
integrationsRoutes.delete('/:id', validate({ params: integrationIdParamSchema }), deleteIntegrationHandler);
