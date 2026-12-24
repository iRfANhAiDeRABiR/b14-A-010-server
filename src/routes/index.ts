import { Router } from 'express';

import type { DatabaseReadinessState } from '../config/database.js';
import { createHealthRouter } from '../modules/health/health.route.js';

export interface ApiRouterOptions {
  checkDatabaseReadiness?: () => DatabaseReadinessState;
}

export function createApiRouter(options: ApiRouterOptions = {}): Router {
  const apiRouter = Router();

  apiRouter.use(
    '/health',
    createHealthRouter({ checkDatabaseReadiness: options.checkDatabaseReadiness }),
  );

  // Future domain modules will be mounted here in Server Steps 02–09:
  // /auth, /profile, /operator, /doctors, /departments, /clinics,
  // /slots, /appointments, /payments, /analytics, /admin,
  // /contact, /saved-specialists, /ai

  return apiRouter;
}
