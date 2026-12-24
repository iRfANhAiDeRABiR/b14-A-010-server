import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';

import { ERROR_CODES, REQUEST_LIMITS } from '../constants/app.constants.js';

export function createHelmetMiddleware(): RequestHandler {
  return helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-site' },
  });
}

export interface RateLimiterOptions {
  windowMs?: number;
  max?: number;
  message?: string;
}

export function createBaselineRateLimiter(options: RateLimiterOptions = {}): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs ?? REQUEST_LIMITS.DEFAULT_RATE_LIMIT_WINDOW_MS,
    limit: options.max ?? REQUEST_LIMITS.DEFAULT_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => {
      // Never block lightweight health or readiness probes
      const path = `${req.baseUrl}${req.path}`;
      return (
        path === '/api/health' ||
        path === '/api/health/ready' ||
        path === '/health' ||
        path === '/health/ready'
      );
    },
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        message: options.message ?? 'Too many requests. Please try again later.',
        code: ERROR_CODES.RATE_LIMITED,
      });
    },
  });
}
