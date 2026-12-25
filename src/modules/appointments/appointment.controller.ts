import type { Request, Response } from 'express';

import { ERROR_CODES } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import { getValidatedData } from '../../middlewares/validateRequest.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import {
  createAppointmentService,
  type AppointmentServiceDependencies,
} from './appointment.service.js';
import type {
  AdminAppointmentsQueryInput,
  CreateAppointmentInput,
  PatientAppointmentsQueryInput,
} from './appointment.validation.js';

function getAuthenticatedUser(req: Request) {
  if (!req.user?.id) {
    throw new AppError(401, 'Authentication required.', ERROR_CODES.SESSION_EXPIRED);
  }
  return req.user;
}

export function createAppointmentController(deps: AppointmentServiceDependencies = {}) {
  const service = createAppointmentService(deps);

  return {
    createAppointment: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const { body } = getValidatedData<CreateAppointmentInput>(res);
      const rawKey = req.header('Idempotency-Key') ?? req.header('idempotency-key');

      const result = await service.createReservation({
        patientUserId: user.id,
        input: body ?? (req.body as CreateAppointmentInput),
        idempotencyKey: rawKey ?? undefined,
      });

      sendResponse(res, {
        statusCode: result.replayed ? 200 : 201,
        message: result.replayed
          ? 'Existing appointment reservation restored.'
          : 'Appointment reserved successfully.',
        data: result.appointment,
      });
    }),

    listPatientAppointments: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const { query } = getValidatedData<unknown, PatientAppointmentsQueryInput>(res);
      const result = await service.listPatientAppointments(
        user.id,
        query ?? { group: 'all', sort: 'upcoming', page: 1, limit: 10 },
      );

      res.status(200).json({
        success: true,
        message: 'Patient appointments retrieved successfully.',
        data: result.data,
        meta: result.meta,
        counts: result.counts,
      });
    }),

    getPatientAppointmentById: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const appointment = await service.getPatientAppointmentById(user.id, appointmentId);

      sendResponse(res, {
        statusCode: 200,
        message: 'Appointment details retrieved successfully.',
        data: appointment,
      });
    }),

    cancelPatientAppointment: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const cancelled = await service.cancelPatientAppointment(user.id, appointmentId);

      sendResponse(res, {
        statusCode: 200,
        message: 'Appointment reservation cancelled and slot released.',
        data: cancelled,
      });
    }),

    getMeetingAccess: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const appointmentId = String(req.params.appointmentId ?? '');
      const access = await service.getAppointmentMeetingAccess({
        callerUserId: user.id,
        callerRole: user.role,
        appointmentId,
      });

      sendResponse(res, {
        statusCode: 200,
        message: 'Consultation meeting access status retrieved.',
        data: access,
      });
    }),

    // ── Admin Appointment Monitoring ──

    listAdminAppointments: catchAsync(async (_req: Request, res: Response) => {
      const { query } = getValidatedData<unknown, AdminAppointmentsQueryInput>(res);
      const result = await service.listAdminAppointments(
        query ?? { page: 1, limit: 10, sort: 'newest' },
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Platform appointments retrieved successfully.',
        data: result.data,
        meta: result.meta,
        summary: result.summary,
      });
    }),

    getAdminAppointmentDetails: catchAsync(async (req: Request, res: Response) => {
      const appointmentId = String(req.params.appointmentId ?? '');
      const details = await service.getAdminAppointmentDetails(appointmentId);

      sendResponse(res, {
        statusCode: 200,
        message: 'Appointment monitoring details retrieved successfully.',
        data: details,
      });
    }),
  };
}
