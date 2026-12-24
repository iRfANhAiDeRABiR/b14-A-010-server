import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

import { logger } from '../utils/logger.js';

function resolveRequestId(req: Request): string {
  const rawHeader = req.get('x-request-id');
  if (rawHeader) {
    const clean = rawHeader.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (clean.length > 0) {
      return clean;
    }
  }
  return crypto.randomUUID();
}

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const startNs = process.hrtime.bigint();
  const requestId = resolveRequestId(req);

  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  res.on('finish', () => {
    const elapsedNs = process.hrtime.bigint() - startNs;
    const durationMs = Number(elapsedNs) / 1_000_000;
    const safePath = `${req.baseUrl || ''}${req.path || req.url.split('?')[0] || '/'}`;

    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';

    logger[level]('HTTP request completed', {
      requestId,
      method: req.method,
      path: safePath,
      statusCode: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
    });
  });

  next();
}
