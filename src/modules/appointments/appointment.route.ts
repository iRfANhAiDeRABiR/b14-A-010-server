import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../middlewares/authenticate.js';
import { authorize } from '../../middlewares/authorize.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { createConsultationController } from '../consultations/consultation.controller.js';
import type { ConsultationServiceDependencies } from '../consultations/consultation.service.js';
import { createReviewController } from '../reviews/review.controller.js';
import type { ReviewServiceDependencies } from '../reviews/review.service.js';
import { createReviewSchema } from '../reviews/review.validation.js';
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
  consultationServiceDeps?: ConsultationServiceDependencies;
  reviewServiceDeps?: ReviewServiceDependencies;
}

export function createAppointmentRouter(options: AppointmentRouterOptions = {}): Router {
  const router = Router();
  const authMiddleware = options.authenticateMiddleware ?? defaultAuthenticate;
  const controller = createAppointmentController(options.serviceDeps);
  const consultationController = createConsultationController(options.consultationServiceDeps);
  const reviewController = createReviewController(options.reviewServiceDeps);

  router.use(authMiddleware);

  // Shared authorized consultation endpoints (assigned patient OR assigned doctor)
  router.get(
    '/:appointmentId/meeting',
    authorize(USER_ROLE.PATIENT, USER_ROLE.OPERATOR),
    controller.getMeetingAccess,
  );
  router.get(
    '/:appointmentId/prescription',
    authorize(USER_ROLE.PATIENT, USER_ROLE.OPERATOR),
    consultationController.getPrescription,
  );
  router.get(
    '/:appointmentId/prescription/download',
    authorize(USER_ROLE.PATIENT, USER_ROLE.OPERATOR),
    consultationController.downloadPrescriptionPdf,
  );
  router.get(
    '/:appointmentId/notes',
    authorize(USER_ROLE.PATIENT, USER_ROLE.OPERATOR),
    consultationController.listConsultationNotes,
  );
  router.get(
    '/:appointmentId/notes/:noteId/download',
    authorize(USER_ROLE.PATIENT, USER_ROLE.OPERATOR),
    consultationController.downloadConsultationNote,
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
  router.post(
    '/:appointmentId/review',
    authorize(USER_ROLE.PATIENT),
    validateRequest(createReviewSchema),
    reviewController.submitReview,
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
