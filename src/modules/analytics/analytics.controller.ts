import type { Request, Response } from 'express';

import { ERROR_CODES } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import { getValidatedData } from '../../middlewares/validateRequest.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import { createAnalyticsService, type AnalyticsServiceDependencies } from './analytics.service.js';
import type {
  AdminAnalyticsQueryInput,
  OperatorAnalyticsQueryInput,
} from './analytics.validation.js';

function getAuthenticatedUserId(req: Request): string {
  if (!req.user?.id) {
    throw new AppError(401, 'Authentication required.', ERROR_CODES.SESSION_EXPIRED);
  }
  return req.user.id;
}

export function createAnalyticsController(deps: AnalyticsServiceDependencies = {}) {
  const service = createAnalyticsService(deps);

  return {
    getOperatorAnalytics: catchAsync(async (req: Request, res: Response) => {
      const doctorUserId = getAuthenticatedUserId(req);
      const { query } = getValidatedData<unknown, OperatorAnalyticsQueryInput>(res);
      const data = await service.getOperatorAnalytics(doctorUserId, query ?? { groupBy: 'month' });

      sendResponse(res, {
        statusCode: 200,
        message: 'Operator analytics aggregated successfully.',
        data,
      });
    }),

    getPatientAnalytics: catchAsync(async (req: Request, res: Response) => {
      const patientUserId = getAuthenticatedUserId(req);
      const data = await service.getPatientAnalytics(patientUserId);

      sendResponse(res, {
        statusCode: 200,
        message: 'Patient analytics loaded successfully.',
        data,
      });
    }),

    getAdminAnalytics: catchAsync(async (_req: Request, res: Response) => {
      const { query } = getValidatedData<unknown, AdminAnalyticsQueryInput>(res);
      const data = await service.getAdminAnalytics(
        query ?? { interval: 'month', timezone: 'Asia/Dhaka' },
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Platform analytics aggregated successfully.',
        data,
      });
    }),
  };
}
