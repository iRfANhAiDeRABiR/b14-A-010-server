import type { Request, Response } from 'express';

import { ERROR_CODES } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import { getValidatedData } from '../../middlewares/validateRequest.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import { createSlotService, type SlotServiceDependencies } from './slot.service.js';
import type {
  DoctorAvailabilityQueryInput,
  DoctorMonthlyAvailabilityQueryInput,
  SlotListQueryInput,
  SlotMutationInput,
  SlotSummaryQueryInput,
} from './slot.validation.js';

function getAuthenticatedUserId(req: Request): string {
  if (!req.user?.id) {
    throw new AppError(401, 'Authentication required.', ERROR_CODES.SESSION_EXPIRED);
  }
  return req.user.id;
}

export function createSlotController(deps: SlotServiceDependencies = {}) {
  const service = createSlotService(deps);

  return {
    listOperatorSlots: catchAsync(async (req: Request, res: Response) => {
      const userId = getAuthenticatedUserId(req);
      const { query } = getValidatedData<unknown, SlotListQueryInput>(res);
      const result = await service.listOperatorSlots(
        userId,
        query ?? { sort: 'earliest', page: 1, limit: 20 },
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Consultation slots retrieved successfully.',
        data: result.data,
        meta: result.meta,
      });
    }),

    getScheduleSummary: catchAsync(async (req: Request, res: Response) => {
      const userId = getAuthenticatedUserId(req);
      const { query } = getValidatedData<unknown, SlotSummaryQueryInput>(res);
      const summary = await service.getScheduleSummary(userId, query ?? {});

      sendResponse(res, {
        statusCode: 200,
        message: 'Schedule summary retrieved successfully.',
        data: summary,
      });
    }),

    getOperatorSlotById: catchAsync(async (req: Request, res: Response) => {
      const userId = getAuthenticatedUserId(req);
      const slotId = String(req.params.slotId ?? '');
      const slot = await service.getOperatorSlotById(userId, slotId);

      sendResponse(res, {
        statusCode: 200,
        message: 'Consultation slot retrieved successfully.',
        data: slot,
      });
    }),

    createSlot: catchAsync(async (req: Request, res: Response) => {
      const userId = getAuthenticatedUserId(req);
      const { body } = getValidatedData<SlotMutationInput>(res);
      const created = await service.createSlot(userId, body ?? (req.body as SlotMutationInput));

      sendResponse(res, {
        statusCode: 201,
        message: 'Consultation slot created successfully.',
        data: created,
      });
    }),

    updateSlot: catchAsync(async (req: Request, res: Response) => {
      const userId = getAuthenticatedUserId(req);
      const slotId = String(req.params.slotId ?? '');
      const { body } = getValidatedData<SlotMutationInput>(res);
      const updated = await service.updateSlot(
        userId,
        slotId,
        body ?? (req.body as SlotMutationInput),
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Consultation slot updated successfully.',
        data: updated,
      });
    }),

    deleteSlot: catchAsync(async (req: Request, res: Response) => {
      const userId = getAuthenticatedUserId(req);
      const slotId = String(req.params.slotId ?? '');
      await service.deleteSlot(userId, slotId);

      sendResponse(res, {
        statusCode: 200,
        message: 'Consultation slot deleted successfully.',
        data: null,
      });
    }),

    // ── Public Doctor Availability Endpoints ──

    getPublicDoctorAvailability: catchAsync(async (req: Request, res: Response) => {
      const doctorId = String(req.params.doctorId ?? '');
      const { query } = getValidatedData<unknown, DoctorAvailabilityQueryInput>(res);
      const result = await service.getPublicDoctorAvailability(doctorId, query!);

      res.status(200).json({
        success: true,
        message: 'Availability retrieved successfully.',
        data: result.data,
        meta: result.meta,
      });
    }),

    getPublicDoctorSlotById: catchAsync(async (req: Request, res: Response) => {
      const doctorId = String(req.params.doctorId ?? '');
      const slotId = String(req.params.slotId ?? '');
      const slot = await service.getPublicDoctorSlotById(doctorId, slotId);

      sendResponse(res, {
        statusCode: 200,
        message: 'Consultation slot retrieved successfully.',
        data: slot,
      });
    }),

    getMonthlyAvailabilitySummary: catchAsync(async (req: Request, res: Response) => {
      const doctorId = String(req.params.doctorId ?? '');
      const { query } = getValidatedData<unknown, DoctorMonthlyAvailabilityQueryInput>(res);
      const summary = await service.getMonthlyAvailabilitySummary(doctorId, query!);

      sendResponse(res, {
        statusCode: 200,
        message: 'Monthly availability summary retrieved successfully.',
        data: summary,
      });
    }),
  };
}
