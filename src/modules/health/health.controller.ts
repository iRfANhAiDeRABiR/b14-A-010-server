import type { Request, Response } from 'express';

import type { DatabaseReadinessState } from '../../config/database.js';
import { sendResponse } from '../../utils/sendResponse.js';
import {
  getHealthLivenessInfo,
  getHealthReadinessInfo,
  getRootServiceInfo,
} from './health.service.js';

export function rootHealthController(_req: Request, res: Response): void {
  sendResponse(res, {
    statusCode: 200,
    message: 'CareSync API is running',
    data: getRootServiceInfo(),
  });
}

export function healthLivenessController(_req: Request, res: Response): void {
  sendResponse(res, {
    statusCode: 200,
    message: 'CareSync API is healthy',
    data: getHealthLivenessInfo(),
  });
}

export function createHealthReadinessController(
  checkDatabaseReadiness?: () => DatabaseReadinessState,
) {
  return (_req: Request, res: Response): void => {
    const result = getHealthReadinessInfo(checkDatabaseReadiness);

    if (result.ready) {
      sendResponse(res, {
        statusCode: 200,
        success: true,
        message: 'CareSync API is ready',
        data: result.data,
      });
      return;
    }

    sendResponse(res, {
      statusCode: 503,
      success: false,
      message: 'Service temporarily unavailable',
      data: result.data,
    });
  };
}
