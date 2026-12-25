import { Router } from 'express';

import { validateRequest } from '../../middlewares/validateRequest.js';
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
}

export function createDoctorRouter(options: DoctorRouterOptions = {}): Router {
  const router = Router();
  const controller = createDoctorController(options.serviceDeps);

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

  return router;
}
