import { Router } from 'express';

import type { DatabaseReadinessState } from '../config/database.js';
import { createAdminRouter, type AdminRouterOptions } from '../modules/admin/admin.route.js';
import { createAuthRouter, type AuthRouterOptions } from '../modules/auth/auth.route.js';
import { createHealthRouter } from '../modules/health/health.route.js';
import {
  createOperatorRouter,
  type OperatorRouterOptions,
} from '../modules/operator/operator.route.js';
import {
  createProfileRouter,
  type ProfileRouterOptions,
} from '../modules/profile/profile.route.js';

export interface ApiRouterOptions {
  checkDatabaseReadiness?: () => DatabaseReadinessState;
  authRouterOptions?: AuthRouterOptions;
  profileRouterOptions?: ProfileRouterOptions;
  operatorRouterOptions?: OperatorRouterOptions;
  adminRouterOptions?: AdminRouterOptions;
}

export function createApiRouter(options: ApiRouterOptions = {}): Router {
  const apiRouter = Router();

  apiRouter.use(
    '/health',
    createHealthRouter({ checkDatabaseReadiness: options.checkDatabaseReadiness }),
  );

  apiRouter.use('/auth', createAuthRouter(options.authRouterOptions));
  apiRouter.use('/profile', createProfileRouter(options.profileRouterOptions));
  apiRouter.use('/operator', createOperatorRouter(options.operatorRouterOptions));
  apiRouter.use('/admin', createAdminRouter(options.adminRouterOptions));

  // Future domain modules will be mounted here in Server Steps 04–09:
  // /doctors, /departments, /clinics, /slots, /appointments,
  // /payments, /analytics, /contact, /saved-specialists, /ai

  return apiRouter;
}
