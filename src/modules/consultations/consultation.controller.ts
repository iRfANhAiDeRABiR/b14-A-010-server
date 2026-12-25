import type { Request, Response } from 'express';

import { ERROR_CODES } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import { getValidatedData } from '../../middlewares/validateRequest.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import {
  createConsultationService,
  type ConsultationServiceDependencies,
} from './consultation.service.js';
import {
  uploadNoteAttachmentFieldsSchema,
  type IssuePrescriptionInput,
  type OperatorQueueQueryInput,
  type OperatorQueueSummaryQueryInput,
  type PrescriptionDraftInput,
  type SaveConsultationNotesInput,
  type UpdateAttendanceInput,
  type UpdateProgressInput,
} from './consultation.validation.js';

function getAuthenticatedUser(req: Request) {
  if (!req.user?.id) {
    throw new AppError(401, 'Authentication required.', ERROR_CODES.SESSION_EXPIRED);
  }
  return req.user;
}

function sanitizeHeaderFilename(rawName: string): string {
  return rawName.replace(/["\\\r\n;]/g, '_').slice(0, 120) || 'caresync-document.pdf';
}

export function createConsultationController(deps: ConsultationServiceDependencies = {}) {
  const service = createConsultationService(deps);

  return {
    listOperatorQueue: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const { query } = getValidatedData<unknown, OperatorQueueQueryInput>(res);
      const result = await service.listOperatorQueue(
        user.id,
        query ?? { sort: 'earliest', page: 1, limit: 20 },
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Operator patient queue retrieved successfully.',
        data: result.data,
        meta: result.meta,
        summary: result.summary,
      });
    }),

    getOperatorQueueSummary: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const { query } = getValidatedData<unknown, OperatorQueueSummaryQueryInput>(res);
      const summary = await service.getOperatorQueueSummary(user.id, query?.date);

      sendResponse(res, {
        statusCode: 200,
        message: 'Queue summary retrieved successfully.',
        data: summary,
      });
    }),

    getOperatorConsultationDetails: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const details = await service.getOperatorConsultationDetails(user.id, appointmentId);

      sendResponse(res, {
        statusCode: 200,
        message: 'Consultation details retrieved successfully.',
        data: details,
      });
    }),

    updateAttendance: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const { body } = getValidatedData<UpdateAttendanceInput>(res);
      const updated = await service.updateAttendance(
        user.id,
        appointmentId,
        body ?? (req.body as UpdateAttendanceInput),
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Patient attendance updated successfully.',
        data: updated,
      });
    }),

    updateProgress: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const { body } = getValidatedData<UpdateProgressInput>(res);
      const updated = await service.updateProgress(
        user.id,
        appointmentId,
        body ?? (req.body as UpdateProgressInput),
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Consultation progress updated successfully.',
        data: updated,
      });
    }),

    savePrescriptionDraft: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const { body } = getValidatedData<PrescriptionDraftInput>(res);
      const draft = await service.savePrescriptionDraft(
        user.id,
        appointmentId,
        body ?? (req.body as PrescriptionDraftInput),
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Digital prescription draft saved.',
        data: draft,
      });
    }),

    issuePrescription: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const { body } = getValidatedData<IssuePrescriptionInput>(res);
      const issued = await service.issuePrescription(
        user.id,
        appointmentId,
        body ?? (req.body as IssuePrescriptionInput),
      );

      sendResponse(res, {
        statusCode: 201,
        message: 'Digital prescription issued successfully.',
        data: issued,
      });
    }),

    getPrescription: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const rx = await service.getPrescription({
        callerUserId: user.id,
        callerRole: user.role,
        appointmentId,
      });

      sendResponse(res, {
        statusCode: 200,
        message: 'Digital prescription retrieved successfully.',
        data: rx,
      });
    }),

    downloadPrescriptionPdf: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const { buffer, filename } = await service.downloadPrescriptionPdf({
        callerUserId: user.id,
        callerRole: user.role,
        appointmentId,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', String(buffer.byteLength));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${sanitizeHeaderFilename(filename)}"`,
      );
      res.status(200).send(buffer);
    }),

    saveConsultationNotes: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const { body } = getValidatedData<SaveConsultationNotesInput>(res);
      const saved = await service.saveConsultationNotes(
        user.id,
        appointmentId,
        body ?? (req.body as SaveConsultationNotesInput),
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Consultation notes saved successfully.',
        data: saved,
      });
    }),

    uploadConsultationAttachment: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const parsed = uploadNoteAttachmentFieldsSchema.parse(req.body ?? {});

      const uploaded = await service.uploadConsultationAttachment({
        doctorUserId: user.id,
        appointmentId,
        file: req.file,
        summary: parsed.summary,
        visibility: parsed.visibility,
      });

      sendResponse(res, {
        statusCode: 201,
        message: 'Consultation attachment uploaded securely.',
        data: uploaded,
      });
    }),

    deleteConsultationAttachment: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const noteId = String(req.params.noteId ?? '');
      await service.deleteConsultationAttachment(user.id, appointmentId, noteId);

      sendResponse(res, {
        statusCode: 200,
        message: 'Consultation draft attachment removed.',
        data: null,
      });
    }),

    listConsultationNotes: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const docs = await service.listConsultationNotes({
        callerUserId: user.id,
        callerRole: user.role,
        appointmentId,
      });

      sendResponse(res, {
        statusCode: 200,
        message: 'Consultation notes retrieved successfully.',
        data: docs,
      });
    }),

    downloadConsultationNote: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const noteId = String(req.params.noteId ?? '');
      const result = await service.downloadConsultationNote({
        callerUserId: user.id,
        callerRole: user.role,
        appointmentId,
        noteId,
      });

      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Length', String(result.fileSize));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${sanitizeHeaderFilename(result.fileName)}"`,
      );
      res.status(200).send(result.buffer);
    }),
  };
}
