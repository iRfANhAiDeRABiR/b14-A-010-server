import type { CorsOptions, CorsOptionsDelegate } from 'cors';
import type { Request } from 'express';

import { ERROR_CODES } from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';

const GATEWAY_CALLBACK_PATHS = new Set([
  '/api/payments/success',
  '/api/payments/fail',
  '/api/payments/cancel',
  '/api/payments/ipn',
  '/api/payments/sslcommerz/success',
  '/api/payments/sslcommerz/fail',
  '/api/payments/sslcommerz/cancel',
  '/api/payments/sslcommerz/ipn',
]);

export function buildAllowedOriginSet(origins: readonly string[]): Set<string> {
  const validOrigins = new Set<string>();

  for (const rawOrigin of origins) {
    const trimmed = rawOrigin.trim();
    if (!trimmed || trimmed.includes('*')) {
      continue;
    }

    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        validOrigins.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origins defensively
    }
  }

  return validOrigins;
}

export function createCorsOptions(allowedOrigins: readonly string[]): CorsOptions {
  const allowlist = buildAllowedOriginSet(allowedOrigins);

  return {
    origin(requestOrigin, callback) {
      // Allow server-to-server, curl, payment webhooks, and same-origin proxy calls without Origin
      if (!requestOrigin) {
        callback(null, true);
        return;
      }

      let normalizedRequestOrigin: string;
      try {
        normalizedRequestOrigin = new URL(requestOrigin).origin;
      } catch {
        callback(
          new AppError(403, 'CORS origin is not allowed.', ERROR_CODES.CORS_FORBIDDEN),
          false,
        );
        return;
      }

      if (allowlist.has(normalizedRequestOrigin)) {
        callback(null, true);
        return;
      }

      callback(new AppError(403, 'CORS origin is not allowed.', ERROR_CODES.CORS_FORBIDDEN), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Requested-With',
      'Idempotency-Key',
      'X-Request-Id',
    ],
    maxAge: 600,
    optionsSuccessStatus: 204,
  };
}

export function createCorsOptionsDelegate(
  allowedOrigins: readonly string[],
): CorsOptionsDelegate<Request> {
  const standardOptions = createCorsOptions(allowedOrigins);

  return (req, callback) => {
    const pathname = (req.path || req.originalUrl || '').split('?')[0]?.replace(/\/+$/, '') ?? '';

    if (GATEWAY_CALLBACK_PATHS.has(pathname)) {
      // Allow cross-site browser form POST redirects from SSLCommerz without reflecting ACAO
      callback(null, { origin: false });
      return;
    }

    callback(null, standardOptions);
  };
}
