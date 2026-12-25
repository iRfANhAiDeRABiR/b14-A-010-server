import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';

import { ERROR_CODES } from '../../constants/app.constants.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { createSupportController } from './support.controller.js';
import type { SupportServiceDependencies } from './support.service.js';
import {
  adminTicketsQuerySchema,
  submitContactTicketSchema,
  updateTicketStatusSchema,
} from './support.validation.js';

export interface ContactRouterOptions {
  enableRateLimit?: boolean;
  serviceDeps?: SupportServiceDependencies;
}

export function createContactRouter(options: ContactRouterOptions = {}): Router {
  const router = Router();
  const controller = createSupportController(options.serviceDeps);

  const contactLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      message: 'Too many support requests submitted recently. Please try again later.',
      code: ERROR_CODES.RATE_LIMITED,
    },
  });

  if (options.enableRateLimit !== false) {
    router.use(contactLimiter);
  }

  router.post('/', validateRequest(submitContactTicketSchema), controller.submitContactTicket);

  return router;
}

export function createAdminTicketRouter(
  options: { serviceDeps?: SupportServiceDependencies } = {},
): Router {
  const router = Router();
  const controller = createSupportController(options.serviceDeps);

  router.get('/', validateRequest({ query: adminTicketsQuerySchema }), controller.listAdminTickets);
  router.get('/:ticketId', controller.getAdminTicketDetails);
  router.patch(
    '/:ticketId/status',
    validateRequest(updateTicketStatusSchema),
    controller.updateAdminTicketStatus,
  );

  return router;
}
