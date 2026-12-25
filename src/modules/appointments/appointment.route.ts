import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../middlewares/authenticate.js';
import { authorize } from '../../middlewares/authorize.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { USER_ROLE } from '../users/user.constants.js';
import { createAppointmentController } from './appointment.controller.js';
import type { AppointmentServiceDependencies } from './appointment.service.js';
import {
  adminAppointmentsQuerySchema,
  createAppointmentSchema,
  patientAppointmentsQuerySchema,
} from './appointment.validation.js';

export interface AppointmentRouterOptions {
  authenticateMiddleware?: RequestHandler;
  serviceDeps?: AppointmentServiceDependencies;
}

export function createAppointmentRouter(options: AppointmentRouterOptions = {}): Router {
  const router = Router();
  const authMiddleware = options.authenticateMiddleware ?? defaultAuthenticate;
  const controller = createAppointmentController(options.serviceDeps);

  router.use(authMiddleware);

  // Shared authorized meeting route (assigned patient OR assigned doctor)
  router.get(
    '/:appointmentId/meeting',
    authorize(USER_ROLE.PATIENT, USER_ROLE.OPERATOR),
    controller.getMeetingAccess,
  );

  // Patient-only appointment booking and management routes
  router.get(
    '/',
    authorize(USER_ROLE.PATIENT),
    validateRequest({ query: patientAppointmentsQuerySchema }),
    controller.listPatientAppointments,
  );
  router.post(
    '/',
    authorize(USER_ROLE.PATIENT),
    validateRequest(createAppointmentSchema),
    controller.createAppointment,
  );
  router.get('/:appointmentId', authorize(USER_ROLE.PATIENT), controller.getPatientAppointmentById);
  router.patch(
    '/:appointmentId/cancel',
    authorize(USER_ROLE.PATIENT),
    controller.cancelPatientAppointment,
  );

  return router;
}

export function createAdminAppointmentRouter(options: AppointmentRouterOptions = {}): Router {
  const router = Router();
  const controller = createAppointmentController(options.serviceDeps);

  router.get(
    '/',
    validateRequest({ query: adminAppointmentsQuerySchema }),
    controller.listAdminAppointments,
  );
  router.get('/:appointmentId', controller.getAdminAppointmentDetails);

  return router;
}
