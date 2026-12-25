import { Router } from 'express';

import { validateRequest } from '../../middlewares/validateRequest.js';
import { createClinicController } from './clinic.controller.js';
import type { ClinicServiceDependencies } from './clinic.service.js';
import { clinicsQuerySchema } from './clinic.validation.js';

export interface ClinicRouterOptions {
  serviceDeps?: ClinicServiceDependencies;
}

export function createClinicRouter(options: ClinicRouterOptions = {}): Router {
  const router = Router();
  const controller = createClinicController(options.serviceDeps);

  router.get('/', validateRequest({ query: clinicsQuerySchema }), controller.listClinics);
  router.get('/:clinicId', controller.getClinicById);

  return router;
}
