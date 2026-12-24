import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';

import { ERROR_CODES } from '../constants/app.constants.js';

export interface AuthRateLimiterOptions {
  windowMs?: number;
  max?: number;
  message?: string;
}

export function createAuthRateLimiter(options: AuthRateLimiterOptions = {}): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs ?? 15 * 60 * 1000,
    limit: options.max ?? 20,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        message: options.message ?? 'Too many authentication attempts. Please try again later.',
        code: ERROR_CODES.RATE_LIMITED,
      });
    },
  });
}

export const loginRateLimiter = createAuthRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
});

export const registerRateLimiter = createAuthRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 15,
});

export const googleAuthRateLimiter = createAuthRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
});
