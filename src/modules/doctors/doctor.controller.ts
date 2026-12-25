import type { Request, Response } from 'express';

import { getValidatedData } from '../../middlewares/validateRequest.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import { createDoctorService, type DoctorServiceDependencies } from './doctor.service.js';
import type {
  DoctorSearchQueryInput,
  DoctorSuggestionsQueryInput,
  FeaturedDoctorsQueryInput,
  RelatedDoctorsQueryInput,
} from './doctor.validation.js';

export function createDoctorController(deps: DoctorServiceDependencies = {}) {
  const service = createDoctorService(deps);

  return {
    getFeaturedDoctors: catchAsync(async (_req: Request, res: Response) => {
      const { query } = getValidatedData<unknown, FeaturedDoctorsQueryInput>(res);
      const doctors = await service.getFeaturedDoctors(query?.limit ?? 4);
      sendResponse(res, {
        statusCode: 200,
        message: 'Featured specialists retrieved successfully.',
        data: doctors,
      });
    }),

    getSuggestions: catchAsync(async (_req: Request, res: Response) => {
      const { query } = getValidatedData<unknown, DoctorSuggestionsQueryInput>(res);
      const suggestions = await service.getSuggestions(query?.search ?? '', query?.limit ?? 6);
      sendResponse(res, {
        statusCode: 200,
        message: 'Search suggestions retrieved successfully.',
        data: suggestions,
      });
    }),

    getLocations: catchAsync(async (_req: Request, res: Response) => {
      const locations = await service.getLocations();
      sendResponse(res, {
        statusCode: 200,
        message: 'Available specialist locations retrieved successfully.',
        data: locations,
      });
    }),

    searchDoctors: catchAsync(async (_req: Request, res: Response) => {
      const { query } = getValidatedData<unknown, DoctorSearchQueryInput>(res);
      const result = await service.searchDoctors(query ?? { sort: 'rating', page: 1, limit: 12 });
      sendResponse(res, {
        statusCode: 200,
        message: 'Doctors retrieved successfully.',
        data: result.data,
        meta: result.meta,
      });
    }),

    getDoctorById: catchAsync(async (req: Request, res: Response) => {
      const doctorId = String(req.params.doctorId ?? '');
      const doctor = await service.getDoctorById(doctorId);
      sendResponse(res, {
        statusCode: 200,
        message: 'Doctor profile retrieved successfully.',
        data: doctor,
      });
    }),

    getRelatedDoctors: catchAsync(async (req: Request, res: Response) => {
      const doctorId = String(req.params.doctorId ?? '');
      const { query } = getValidatedData<unknown, RelatedDoctorsQueryInput>(res);
      const doctors = await service.getRelatedDoctors(doctorId, query?.limit ?? 4);
      sendResponse(res, {
        statusCode: 200,
        message: 'Related medical specialists retrieved successfully.',
        data: doctors,
      });
    }),
  };
}
