import type { Request, Response } from 'express';

import { ERROR_CODES } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import {
  createSavedSpecialistService,
  type SavedSpecialistServiceDependencies,
} from './savedSpecialist.service.js';

function getPatientId(req: Request): string {
  if (!req.user?.id) {
    throw new AppError(401, 'Authentication required.', ERROR_CODES.SESSION_EXPIRED);
  }
  return req.user.id;
}

export function createSavedSpecialistController(deps: SavedSpecialistServiceDependencies = {}) {
  const service = createSavedSpecialistService(deps);

  return {
    listSaved: catchAsync(async (req: Request, res: Response) => {
      const patientId = getPatientId(req);
      const data = await service.listSavedSpecialists(patientId);
      sendResponse(res, {
        statusCode: 200,
        message: 'Saved specialists retrieved successfully.',
        data,
      });
    }),

    saveSpecialist: catchAsync(async (req: Request, res: Response) => {
      const patientId = getPatientId(req);
      const doctorId = String(req.params.doctorId ?? '');
      const data = await service.saveSpecialist(patientId, doctorId);
      sendResponse(res, {
        statusCode: 200,
        message: 'Specialist saved successfully.',
        data,
      });
    }),

    removeSpecialist: catchAsync(async (req: Request, res: Response) => {
      const patientId = getPatientId(req);
      const doctorId = String(req.params.doctorId ?? '');
      const data = await service.removeSavedSpecialist(patientId, doctorId);
      sendResponse(res, {
        statusCode: 200,
        message: 'Specialist removed from your saved list.',
        data,
      });
    }),
  };
}
