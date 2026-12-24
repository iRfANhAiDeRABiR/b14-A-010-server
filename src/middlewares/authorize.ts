import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { ERROR_CODES, type UserRole } from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';

export function authorize(...allowedRoles: UserRole[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'Authentication required.', ERROR_CODES.SESSION_EXPIRED));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(
          403,
          'You do not have permission to access this resource.',
          ERROR_CODES.FORBIDDEN,
        ),
      );
      return;
    }

    next();
  };
}
