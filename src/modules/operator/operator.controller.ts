import type { Request, Response } from 'express';

import { getValidatedData } from '../../middlewares/validateRequest.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import {
  createOperatorService,
  operatorService as defaultOperatorService,
  type OperatorServiceDependencies,
} from './operator.service.js';
import {
  uploadDocumentCategorySchema,
  type SubmitOperatorApplicationInput,
} from './operator.validation.js';

export function createOperatorController(deps?: OperatorServiceDependencies) {
  const service = deps ? createOperatorService(deps) : defaultOperatorService;

  return {
    getProfile: catchAsync(async (req: Request, res: Response) => {
      const profile = await service.getOperatorProfile(req.user!.id);
      sendResponse(res, {
        statusCode: 200,
        message: 'Operator profile retrieved.',
        data: profile,
      });
    }),

    uploadDocument: catchAsync(async (req: Request, res: Response) => {
      const parsedBody = uploadDocumentCategorySchema.parse(req.body);
      const uploaded = await service.uploadVerificationDocument({
        userId: req.user!.id,
        category: parsedBody.category,
        file: req.file,
      });

      sendResponse(res, {
        statusCode: 201,
        message: 'Verification document stored securely.',
        data: uploaded,
      });
    }),

    submitApplication: catchAsync(async (req: Request, res: Response) => {
      const validated = getValidatedData<SubmitOperatorApplicationInput>(res);
      const body = validated.body ?? (req.body as SubmitOperatorApplicationInput);

      const profile = await service.submitOrResubmitApplication(req.user!.id, body);

      sendResponse(res, {
        statusCode: 200,
        message: 'Professional application submitted for administrator review.',
        data: profile,
      });
    }),
  };
}

export const operatorController = createOperatorController();
