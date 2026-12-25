import type { Request, Response } from 'express';

import { getValidatedData } from '../../middlewares/validateRequest.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import { createClinicService, type ClinicServiceDependencies } from './clinic.service.js';
import type { ClinicsQueryInput } from './clinic.validation.js';

export function createClinicController(deps: ClinicServiceDependencies = {}) {
  const service = createClinicService(deps);

  return {
    listClinics: catchAsync(async (_req: Request, res: Response) => {
      const { query } = getValidatedData<unknown, ClinicsQueryInput>(res);
      const result = await service.listPublicClinics(query ?? { page: 1, limit: 9 });
      sendResponse(res, {
        statusCode: 200,
        message: 'Clinics retrieved successfully.',
        data: result.data,
        meta: result.meta,
      });
    }),

    getClinicById: catchAsync(async (req: Request, res: Response) => {
      const clinicId = String(req.params.clinicId ?? '');
      const clinic = await service.getPublicClinicById(clinicId);
      sendResponse(res, {
        statusCode: 200,
        message: 'Clinic details retrieved successfully.',
        data: clinic,
      });
    }),
  };
}
