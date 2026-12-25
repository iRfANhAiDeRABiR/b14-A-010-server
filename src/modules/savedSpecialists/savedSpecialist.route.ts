import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../middlewares/authenticate.js';
import { authorize } from '../../middlewares/authorize.js';
import { USER_ROLE } from '../users/user.constants.js';
import { createSavedSpecialistController } from './savedSpecialist.controller.js';
import type { SavedSpecialistServiceDependencies } from './savedSpecialist.service.js';

export interface SavedSpecialistRouterOptions {
  authenticateMiddleware?: RequestHandler;
  serviceDeps?: SavedSpecialistServiceDependencies;
}

export function createSavedSpecialistRouter(options: SavedSpecialistRouterOptions = {}): Router {
  const router = Router();
  const authMiddleware = options.authenticateMiddleware ?? defaultAuthenticate;
  const controller = createSavedSpecialistController(options.serviceDeps);

  router.use(authMiddleware, authorize(USER_ROLE.PATIENT));

  router.get('/', controller.listSaved);
  router.put('/:doctorId', controller.saveSpecialist);
  router.delete('/:doctorId', controller.removeSpecialist);

  return router;
}
