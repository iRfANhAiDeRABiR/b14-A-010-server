import type { Request, Response } from 'express';

import { getValidatedData } from '../../middlewares/validateRequest.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import type { UpdateProfileInput } from './profile.validation.js';
import {
  createProfileService,
  profileService as defaultProfileService,
  type ProfileServiceDependencies,
} from './profile.service.js';

export function createProfileController(deps?: ProfileServiceDependencies) {
  const service = deps ? createProfileService(deps) : defaultProfileService;

  return {
    getProfile: catchAsync(async (req: Request, res: Response) => {
      const profile = await service.getMyProfile(req.user!.id);
      sendResponse(res, {
        statusCode: 200,
        message: 'Profile fetched successfully.',
        data: profile,
      });
    }),

    updateProfile: catchAsync(async (req: Request, res: Response) => {
      const validated = getValidatedData<UpdateProfileInput>(res);
      const body = validated.body ?? (req.body as UpdateProfileInput);
      const profile = await service.updateMyProfile(req.user!.id, body);

      sendResponse(res, {
        statusCode: 200,
        message: 'Profile updated successfully.',
        data: profile,
      });
    }),

    uploadAvatar: catchAsync(async (req: Request, res: Response) => {
      const result = await service.uploadMyAvatar(req.user!.id, req.file);
      sendResponse(res, {
        statusCode: 200,
        message: 'Profile photo updated successfully.',
        data: result,
      });
    }),
  };
}

export const profileController = createProfileController();
