import type { Request, Response } from 'express';

import { getValidatedData } from '../../middlewares/validateRequest.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import { createSupportService, type SupportServiceDependencies } from './support.service.js';
import type {
  AdminTicketsQueryInput,
  SubmitContactTicketInput,
  UpdateTicketStatusInput,
} from './support.validation.js';

export function createSupportController(deps: SupportServiceDependencies = {}) {
  const service = createSupportService(deps);

  return {
    submitContactTicket: catchAsync(async (req: Request, res: Response) => {
      const { body } = getValidatedData<SubmitContactTicketInput>(res);
      const rawKey = req.header('Idempotency-Key') ?? req.header('idempotency-key');

      const data = await service.submitPublicTicket({
        input: body ?? (req.body as SubmitContactTicketInput),
        authenticatedUserId: req.user?.id ?? null,
        idempotencyKey: rawKey ?? undefined,
      });

      sendResponse(res, {
        statusCode: 201,
        message: 'Support ticket submitted successfully.',
        data,
      });
    }),

    listAdminTickets: catchAsync(async (_req: Request, res: Response) => {
      const { query } = getValidatedData<unknown, AdminTicketsQueryInput>(res);
      const result = await service.listAdminTickets(
        query ?? { page: 1, limit: 10, sort: 'newest' },
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Support tickets retrieved successfully.',
        data: result.data,
        meta: result.meta,
        summary: result.summary,
      });
    }),

    getAdminTicketDetails: catchAsync(async (req: Request, res: Response) => {
      const ticketId = String(req.params.ticketId ?? '');
      const details = await service.getAdminTicketDetails(ticketId);

      sendResponse(res, {
        statusCode: 200,
        message: 'Support ticket details retrieved successfully.',
        data: details,
      });
    }),

    updateAdminTicketStatus: catchAsync(async (req: Request, res: Response) => {
      const ticketId = String(req.params.ticketId ?? '');
      const { body } = getValidatedData<UpdateTicketStatusInput>(res);

      const updated = await service.updateAdminTicketStatus({
        identifier: ticketId,
        input: body ?? (req.body as UpdateTicketStatusInput),
        actorAdminName: res.locals.authenticatedUserDoc?.name || 'Administrator',
      });

      sendResponse(res, {
        statusCode: 200,
        message: 'Support ticket status updated successfully.',
        data: updated,
      });
    }),
  };
}
