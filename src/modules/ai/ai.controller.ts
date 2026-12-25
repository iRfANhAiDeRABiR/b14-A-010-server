import type { Request, Response } from 'express';

import { getValidatedData } from '../../middlewares/validateRequest.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import { createAiService, type AiServiceDependencies } from './ai.service.js';
import type { AiChatRequestInput } from './ai.validation.js';

export function createAiController(deps: AiServiceDependencies = {}) {
  const service = createAiService(deps);

  return {
    chat: catchAsync(async (req: Request, res: Response) => {
      const { body } = getValidatedData<AiChatRequestInput>(res);
      const data = await service.chat(body ?? (req.body as AiChatRequestInput));

      sendResponse(res, {
        statusCode: 200,
        message: 'Guidance generated successfully.',
        data,
      });
    }),
  };
}
