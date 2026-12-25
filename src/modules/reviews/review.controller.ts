import type { Request, Response } from 'express';

import { ERROR_CODES } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import { getValidatedData } from '../../middlewares/validateRequest.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import { createReviewService, type ReviewServiceDependencies } from './review.service.js';
import type { CreateReviewInput, DoctorReviewsQueryInput } from './review.validation.js';

export function createReviewController(deps: ReviewServiceDependencies = {}) {
  const service = createReviewService(deps);

  return {
    submitReview: catchAsync(async (req: Request, res: Response) => {
      if (!req.user?.id) {
        throw new AppError(401, 'Authentication required.', ERROR_CODES.SESSION_EXPIRED);
      }
      const appointmentId = String(req.params.appointmentId ?? '');
      const { body } = getValidatedData<CreateReviewInput>(res);

      const created = await service.submitAppointmentReview({
        patientUserId: req.user.id,
        appointmentId,
        input: body ?? (req.body as CreateReviewInput),
      });

      sendResponse(res, {
        statusCode: 201,
        message: 'Review submitted successfully.',
        data: created,
      });
    }),

    listDoctorReviews: catchAsync(async (req: Request, res: Response) => {
      const doctorId = String(req.params.doctorId ?? '');
      const { query } = getValidatedData<unknown, DoctorReviewsQueryInput>(res);
      const result = await service.listDoctorReviews(
        doctorId,
        query ?? { page: 1, limit: 5, sort: 'recent' },
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Reviews retrieved successfully.',
        data: result.data,
        meta: result.meta,
        summary: result.summary,
      });
    }),
  };
}
