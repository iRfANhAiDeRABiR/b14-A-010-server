import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';

import { ERROR_CODES } from '../../constants/app.constants.js';
import { authenticate as defaultAuthenticate } from '../../middlewares/authenticate.js';
import { authorize } from '../../middlewares/authorize.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { USER_ROLE } from '../users/user.constants.js';
import { createAiController } from './ai.controller.js';
import type { AiServiceDependencies } from './ai.service.js';
import { aiChatRequestSchema } from './ai.validation.js';

export interface AiRouterOptions {
  authenticateMiddleware?: RequestHandler;
  enableRateLimit?: boolean;
  serviceDeps?: AiServiceDependencies;
}

export function createAiRouter(options: AiRouterOptions = {}): Router {
  const router = Router();
  const authMiddleware = options.authenticateMiddleware ?? defaultAuthenticate;
  const controller = createAiController(options.serviceDeps);

  const aiRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      message: 'AI assistant rate limit reached. Please wait a few minutes and try again.',
      code: ERROR_CODES.RATE_LIMITED,
    },
  });

  if (options.enableRateLimit !== false) {
    router.use(aiRateLimiter);
  }

  router.post(
    '/chat',
    authMiddleware,
    authorize(USER_ROLE.PATIENT),
    validateRequest(aiChatRequestSchema),
    controller.chat,
  );

  return router;
}
