import { Router } from 'express';

import { consultationAttachmentUploadMiddleware } from '../../middlewares/uploadMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { createConsultationController } from './consultation.controller.js';
import type { ConsultationServiceDependencies } from './consultation.service.js';
import {
  issuePrescriptionSchema,
  operatorQueueQuerySchema,
  operatorQueueSummaryQuerySchema,
  prescriptionDraftSchema,
  saveConsultationNotesSchema,
  updateAttendanceSchema,
  updateProgressSchema,
} from './consultation.validation.js';

export interface ConsultationRouterOptions {
  serviceDeps?: ConsultationServiceDependencies;
}

/**
 * Mounted under `/api/operator/appointments` (already behind authenticate + authorize('operator') + requireApprovedOperator).
 */
export function createOperatorConsultationRouter(options: ConsultationRouterOptions = {}): Router {
  const router = Router();
  const controller = createConsultationController(options.serviceDeps);

  router.get(
    '/summary',
    validateRequest({ query: operatorQueueSummaryQuerySchema }),
    controller.getOperatorQueueSummary,
  );
  router.get(
    '/',
    validateRequest({ query: operatorQueueQuerySchema }),
    controller.listOperatorQueue,
  );
  router.get('/:appointmentId', controller.getOperatorConsultationDetails);

  router.patch(
    '/:appointmentId/attendance',
    validateRequest(updateAttendanceSchema),
    controller.updateAttendance,
  );
  router.patch(
    '/:appointmentId/progress',
    validateRequest(updateProgressSchema),
    controller.updateProgress,
  );

  router.put(
    '/:appointmentId/prescription/draft',
    validateRequest(prescriptionDraftSchema),
    controller.savePrescriptionDraft,
  );
  router.post(
    '/:appointmentId/prescription',
    validateRequest(issuePrescriptionSchema),
    controller.issuePrescription,
  );

  router.post(
    '/:appointmentId/notes',
    validateRequest(saveConsultationNotesSchema),
    controller.saveConsultationNotes,
  );
  router.post(
    '/:appointmentId/notes/attachments',
    consultationAttachmentUploadMiddleware,
    controller.uploadConsultationAttachment,
  );
  router.delete('/:appointmentId/notes/:noteId', controller.deleteConsultationAttachment);

  return router;
}
