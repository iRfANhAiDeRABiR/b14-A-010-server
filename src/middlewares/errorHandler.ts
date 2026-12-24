import type { ErrorRequestHandler } from 'express';

import { normalizeError } from '../errors/normalizeError.js';
import { logger, maskSensitiveText } from '../utils/logger.js';

export function createErrorHandler(options: { isProduction: boolean }): ErrorRequestHandler {
  return (err, req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }

    const normalized = normalizeError(err, { isProduction: options.isProduction });
    const safePath = `${req.baseUrl || ''}${req.path || '/'}`;

    if (!normalized.isOperational || normalized.statusCode >= 500) {
      const detail = err instanceof Error ? maskSensitiveText(err.message) : 'Unexpected error';
      logger.error('Unhandled API error', {
        requestId: res.locals.requestId,
        method: req.method,
        path: safePath,
        statusCode: normalized.statusCode,
        code: normalized.body.code,
        detail,
        ...(!options.isProduction && err instanceof Error && err.stack
          ? { stack: maskSensitiveText(err.stack.split('\n').slice(0, 4).join(' | ')) }
          : {}),
      });
    }

    res.status(normalized.statusCode).json(normalized.body);
  };
}
