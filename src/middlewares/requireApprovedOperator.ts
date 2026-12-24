import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { ERROR_CODES } from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';
import {
  ACCOUNT_STATUS,
  DOCTOR_APPLICATION_STATUS,
  USER_ROLE,
} from '../modules/users/user.constants.js';

export interface OperatorApprovalDependencies {
  /**
   * Authoritative Step 03 integration hook for checking DoctorProfile / Application records.
   * When omitted in Step 02, falls back cleanly to the DB user's application status.
   */
  isOperatorApprovedInDb?: (userId: string) => Promise<boolean>;
}

export function createRequireApprovedOperatorMiddleware(
  deps: OperatorApprovalDependencies = {},
): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new AppError(401, 'Authentication required.', ERROR_CODES.SESSION_EXPIRED);
      }

      if (req.user.role !== USER_ROLE.OPERATOR) {
        throw new AppError(
          403,
          'You do not have permission to access this resource.',
          ERROR_CODES.FORBIDDEN,
        );
      }

      if (req.user.accountStatus === ACCOUNT_STATUS.SUSPENDED) {
        throw new AppError(
          403,
          'Your account has been suspended. Please contact support.',
          ERROR_CODES.ACCOUNT_SUSPENDED,
        );
      }

      const isApproved = deps.isOperatorApprovedInDb
        ? await deps.isOperatorApprovedInDb(req.user.id)
        : req.user.professionalApplicationStatus === DOCTOR_APPLICATION_STATUS.APPROVED;

      if (!isApproved) {
        throw new AppError(
          403,
          'Your professional application must be approved before accessing specialist operations.',
          ERROR_CODES.OPERATOR_NOT_APPROVED,
        );
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

export const requireApprovedOperator = createRequireApprovedOperatorMiddleware();
