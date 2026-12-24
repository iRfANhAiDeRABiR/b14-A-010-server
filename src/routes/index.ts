import { Router } from 'express';

import type { DatabaseReadinessState } from '../config/database.js';
import { createAuthRouter, type AuthRouterOptions } from '../modules/auth/auth.route.js';
import { createHealthRouter } from '../modules/health/health.route.js';

export interface ApiRouterOptions {
  checkDatabaseReadiness?: () => DatabaseReadinessState;
  authRouterOptions?: AuthRouterOptions;
}

export function createApiRouter(options: ApiRouterOptions = {}): Router {
  const apiRouter = Router();

  apiRouter.use(
    '/health',
    createHealthRouter({ checkDatabaseReadiness: options.checkDatabaseReadiness }),
  );

  apiRouter.use('/auth', createAuthRouter(options.authRouterOptions));

  // Future domain modules will be mounted here in Server Steps 03–09:
  // /profile, /operator, /doctors, /departments, /clinics,
  // /slots, /appointments, /payments, /analytics, /admin,
  // /contact, /saved-specialists, /ai

  return apiRouter;
}
