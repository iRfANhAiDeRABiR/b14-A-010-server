import type { Request, Response } from 'express';

import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import { createHomeService, type HomeServiceDependencies } from './home.service.js';

export function createHomeController(deps: HomeServiceDependencies = {}) {
  const service = createHomeService(deps);

  return {
    getOverview: catchAsync(async (_req: Request, res: Response) => {
      const data = await service.getHomepageOverview();
      sendResponse(res, {
        statusCode: 200,
        message: 'Homepage data retrieved successfully.',
        data,
      });
    }),
  };
}
