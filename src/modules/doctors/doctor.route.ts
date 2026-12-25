import { Router } from 'express';

import { validateRequest } from '../../middlewares/validateRequest.js';
import { createReviewController } from '../reviews/review.controller.js';
import type { ReviewServiceDependencies } from '../reviews/review.service.js';
import { doctorReviewsQuerySchema } from '../reviews/review.validation.js';
import { createSlotController } from '../slots/slot.controller.js';
import type { SlotServiceDependencies } from '../slots/slot.service.js';
import {
  doctorAvailabilityQuerySchema,
  doctorMonthlyAvailabilityQuerySchema,
} from '../slots/slot.validation.js';
import { createDoctorController } from './doctor.controller.js';
import type { DoctorServiceDependencies } from './doctor.service.js';
import {
  doctorSearchQuerySchema,
  doctorSuggestionsQuerySchema,
  featuredDoctorsQuerySchema,
  relatedDoctorsQuerySchema,
} from './doctor.validation.js';

export interface DoctorRouterOptions {
  serviceDeps?: DoctorServiceDependencies;
  slotServiceDeps?: SlotServiceDependencies;
  reviewServiceDeps?: ReviewServiceDependencies;
}

export function createDoctorRouter(options: DoctorRouterOptions = {}): Router {
  const router = Router();
  const controller = createDoctorController(options.serviceDeps);
  const slotController = createSlotController(options.slotServiceDeps);
  const reviewController = createReviewController(options.reviewServiceDeps);

  // Static segments must precede :doctorId param routes
  router.get(
    '/featured',
    validateRequest({ query: featuredDoctorsQuerySchema }),
    controller.getFeaturedDoctors,
  );
  router.get(
    '/suggestions',
    validateRequest({ query: doctorSuggestionsQuerySchema }),
    controller.getSuggestions,
  );
  router.get('/locations', controller.getLocations);

  router.get('/', validateRequest({ query: doctorSearchQuerySchema }), controller.searchDoctors);
  router.get('/:doctorId', controller.getDoctorById);
  router.get(
    '/:doctorId/related',
    validateRequest({ query: relatedDoctorsQuerySchema }),
    controller.getRelatedDoctors,
  );
  router.get(
    '/:doctorId/reviews',
    validateRequest({ query: doctorReviewsQuerySchema }),
    reviewController.listDoctorReviews,
  );
  router.get(
    '/:doctorId/availability',
    validateRequest({ query: doctorAvailabilityQuerySchema }),
    slotController.getPublicDoctorAvailability,
  );
  router.get('/:doctorId/availability/:slotId', slotController.getPublicDoctorSlotById);
  router.get(
    '/:doctorId/availability-summary',
    validateRequest({ query: doctorMonthlyAvailabilityQuerySchema }),
    slotController.getMonthlyAvailabilitySummary,
  );

  return router;
}
