import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../middlewares/authenticate.js';
import { avatarUploadMiddleware } from '../../middlewares/uploadMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { createProfileController } from './profile.controller.js';
import type { ProfileServiceDependencies } from './profile.service.js';
import { updateProfileSchema } from './profile.validation.js';

export interface ProfileRouterOptions {
  authenticateMiddleware?: RequestHandler;
  serviceDeps?: ProfileServiceDependencies;
}

export function createProfileRouter(options: ProfileRouterOptions = {}): Router {
  const router = Router();
  const authMiddleware = options.authenticateMiddleware ?? defaultAuthenticate;
  const controller = createProfileController(options.serviceDeps);

  router.use(authMiddleware);

  router.get('/', controller.getProfile);
  router.patch('/', validateRequest(updateProfileSchema), controller.updateProfile);
  router.post('/avatar', avatarUploadMiddleware, controller.uploadAvatar);

  return router;
}

export const profileRouter = createProfileRouter();
