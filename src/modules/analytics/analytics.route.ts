import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../middlewares/authenticate.js';
import { authorize } from '../../middlewares/authorize.js';
import { requireApprovedOperator as defaultRequireApproved } from '../../middlewares/requireApprovedOperator.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { USER_ROLE } from '../users/user.constants.js';
import { createAnalyticsController } from './analytics.controller.js';
import type { AnalyticsServiceDependencies } from './analytics.service.js';
import { adminAnalyticsQuerySchema, operatorAnalyticsQuerySchema } from './analytics.validation.js';

export interface AnalyticsRouterOptions {
  authenticateMiddleware?: RequestHandler;
  requireApprovedOperatorMiddleware?: RequestHandler;
  serviceDeps?: AnalyticsServiceDependencies;
}

export function createAnalyticsRouter(options: AnalyticsRouterOptions = {}): Router {
  const router = Router();
  const authMiddleware = options.authenticateMiddleware ?? defaultAuthenticate;
  const approvedMiddleware = options.requireApprovedOperatorMiddleware ?? defaultRequireApproved;
  const controller = createAnalyticsController(options.serviceDeps);

  router.get(
    '/operator',
    authMiddleware,
    authorize(USER_ROLE.OPERATOR),
    approvedMiddleware,
    validateRequest({ query: operatorAnalyticsQuerySchema }),
    controller.getOperatorAnalytics,
  );

  router.get(
    '/patient',
    authMiddleware,
    authorize(USER_ROLE.PATIENT),
    controller.getPatientAnalytics,
  );

  return router;
}

export function createAdminAnalyticsRouter(
  options: { serviceDeps?: AnalyticsServiceDependencies } = {},
): Router {
  const router = Router();
  const controller = createAnalyticsController(options.serviceDeps);

  router.get(
    '/',
    validateRequest({ query: adminAnalyticsQuerySchema }),
    controller.getAdminAnalytics,
  );

  return router;
}
