import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { buildAllowedOriginSet } from '../config/cors.js';
import { ERROR_CODES } from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';
import { resolveAuthCookieName } from '../utils/authCookie.js';

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * External payment gateway callback routes authenticate exclusively via server-to-server
 * SSLCommerz Validation API (never browser cookies) and receive cross-site POST forms.
 */
const CSRF_EXEMPT_GATEWAY_CALLBACK_PATHS = new Set([
  '/api/payments/success',
  '/api/payments/fail',
  '/api/payments/cancel',
  '/api/payments/ipn',
  '/api/payments/sslcommerz/success',
  '/api/payments/sslcommerz/fail',
  '/api/payments/sslcommerz/cancel',
  '/api/payments/sslcommerz/ipn',
]);

export interface CsrfProtectionOptions {
  getAllowedOrigins: () => readonly string[];
  getCookieName?: () => string;
}

/**
 * Protects cookie-authenticated state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`)
 * against cross-site request forgery by validating Fetch metadata and trusted Origins/Referers.
 */
export function createCsrfProtectionMiddleware(options: CsrfProtectionOptions): RequestHandler {
  const getCookieName = options.getCookieName ?? (() => resolveAuthCookieName());

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (SAFE_HTTP_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const normalizedPath = req.path.replace(/\/+$/, '');
    if (CSRF_EXEMPT_GATEWAY_CALLBACK_PATHS.has(normalizedPath)) {
      next();
      return;
    }

    const cookieName = getCookieName();
    const hasAuthCookie = Boolean(
      req.cookies && typeof req.cookies[cookieName] === 'string' && req.cookies[cookieName],
    );

    if (!hasAuthCookie) {
      next();
      return;
    }

    const fetchSite = req.get('sec-fetch-site')?.trim().toLowerCase();
    if (fetchSite === 'cross-site') {
      next(
        new AppError(
          403,
          'Cross-site state-changing request is forbidden.',
          ERROR_CODES.CSRF_FORBIDDEN,
        ),
      );
      return;
    }

    const allowlist = buildAllowedOriginSet(options.getAllowedOrigins());
    const rawOrigin = req.get('origin')?.trim();

    if (rawOrigin) {
      if (rawOrigin === 'null') {
        next(
          new AppError(
            403,
            'Untrusted origin on cookie-authenticated request.',
            ERROR_CODES.CSRF_FORBIDDEN,
          ),
        );
        return;
      }

      try {
        const normalizedOrigin = new URL(rawOrigin).origin;
        if (!allowlist.has(normalizedOrigin)) {
          next(
            new AppError(
              403,
              'Untrusted origin on cookie-authenticated request.',
              ERROR_CODES.CSRF_FORBIDDEN,
            ),
          );
          return;
        }
        next();
        return;
      } catch {
        next(
          new AppError(
            403,
            'Invalid origin header on cookie-authenticated request.',
            ERROR_CODES.CSRF_FORBIDDEN,
          ),
        );
        return;
      }
    }

    const rawReferer = req.get('referer')?.trim();
    if (rawReferer) {
      try {
        const refererOrigin = new URL(rawReferer).origin;
        if (allowlist.has(refererOrigin)) {
          next();
          return;
        }
      } catch {
        // Fall through to 403 CSRF rejection
      }
    }

    next(
      new AppError(
        403,
        'Missing verified origin for cookie-authenticated request.',
        ERROR_CODES.CSRF_FORBIDDEN,
      ),
    );
  };
}
