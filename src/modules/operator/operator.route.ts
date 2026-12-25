import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../middlewares/authenticate.js';
import { authorize } from '../../middlewares/authorize.js';
import { credentialDocumentUploadMiddleware } from '../../middlewares/uploadMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { USER_ROLE } from '../users/user.constants.js';
import { createOperatorController } from './operator.controller.js';
import type { OperatorServiceDependencies } from './operator.service.js';
import { submitOperatorApplicationSchema } from './operator.validation.js';

export interface OperatorRouterOptions {
  authenticateMiddleware?: RequestHandler;
  serviceDeps?: OperatorServiceDependencies;
}

export function createOperatorRouter(options: OperatorRouterOptions = {}): Router {
  const router = Router();
  const authMiddleware = options.authenticateMiddleware ?? defaultAuthenticate;
  const controller = createOperatorController(options.serviceDeps);

  router.use(authMiddleware, authorize(USER_ROLE.OPERATOR));

  router.get('/profile', controller.getProfile);
  router.post('/documents', credentialDocumentUploadMiddleware, controller.uploadDocument);
  router.put(
    '/profile',
    validateRequest(submitOperatorApplicationSchema),
    controller.submitApplication,
  );

  return router;
}

export const operatorRouter = createOperatorRouter();
