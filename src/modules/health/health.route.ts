import { Router } from 'express';

import type { DatabaseReadinessState } from '../../config/database.js';
import { createHealthReadinessController, healthLivenessController } from './health.controller.js';

export function createHealthRouter(options?: {
  checkDatabaseReadiness?: () => DatabaseReadinessState;
}): Router {
  const router = Router();

  router.get('/', healthLivenessController);
  router.get('/ready', createHealthReadinessController(options?.checkDatabaseReadiness));

  return router;
}
