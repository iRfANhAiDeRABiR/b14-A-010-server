import type { NextFunction, Request, Response } from 'express';

import { ERROR_CODES } from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(AppError.notFound('Route not found', ERROR_CODES.ROUTE_NOT_FOUND));
}
