import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../middlewares/authenticate.js';
import {
  googleAuthRateLimiter,
  loginRateLimiter,
  registerRateLimiter,
} from '../../middlewares/authRateLimiter.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  authController as defaultAuthController,
  createAuthController,
  type AuthControllerDependencies,
} from './auth.controller.js';
import { googleAuthSchema, loginSchema, registerSchema } from './auth.validation.js';

export interface AuthRouterOptions extends AuthControllerDependencies {
  authenticateMiddleware?: RequestHandler;
  enableAuthRateLimiters?: boolean;
}

export function createAuthRouter(options: AuthRouterOptions = {}): Router {
  const router = Router();
  const controller =
    options.authService || options.getCookieSettings
      ? createAuthController({
          authService: options.authService,
          getCookieSettings: options.getCookieSettings,
        })
      : defaultAuthController;

  const authMiddleware = options.authenticateMiddleware ?? defaultAuthenticate;
  const useRateLimiters = options.enableAuthRateLimiters !== false;

  router.post(
    '/register',
    ...(useRateLimiters ? [registerRateLimiter] : []),
    validateRequest(registerSchema),
    controller.register,
  );

  router.post(
    '/login',
    ...(useRateLimiters ? [loginRateLimiter] : []),
    validateRequest(loginSchema),
    controller.login,
  );

  router.post(
    '/google',
    ...(useRateLimiters ? [googleAuthRateLimiter] : []),
    validateRequest(googleAuthSchema),
    controller.googleLogin,
  );

  router.get('/me', authMiddleware, controller.getCurrentUser);
  router.post('/logout', controller.logout);

  return router;
}

export const authRouter = createAuthRouter();
