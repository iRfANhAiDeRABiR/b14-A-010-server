import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../middlewares/authenticate.js';
import { authorize } from '../../middlewares/authorize.js';
import { requireApprovedOperator as defaultRequireApproved } from '../../middlewares/requireApprovedOperator.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { USER_ROLE } from '../users/user.constants.js';
import { createSlotController } from './slot.controller.js';
import type { SlotServiceDependencies } from './slot.service.js';
import {
  slotListQuerySchema,
  slotMutationBodySchema,
  slotSummaryQuerySchema,
} from './slot.validation.js';

export interface SlotRouterOptions {
  authenticateMiddleware?: RequestHandler;
  requireApprovedOperatorMiddleware?: RequestHandler;
  serviceDeps?: SlotServiceDependencies;
}

export function createSlotRouter(options: SlotRouterOptions = {}): Router {
  const router = Router();
  const authMiddleware = options.authenticateMiddleware ?? defaultAuthenticate;
  const approvedMiddleware = options.requireApprovedOperatorMiddleware ?? defaultRequireApproved;
  const controller = createSlotController(options.serviceDeps);

  router.use(authMiddleware, authorize(USER_ROLE.OPERATOR), approvedMiddleware);

  // Static segments precede :slotId param routes
  router.get(
    '/summary',
    validateRequest({ query: slotSummaryQuerySchema }),
    controller.getScheduleSummary,
  );

  router.get('/', validateRequest({ query: slotListQuerySchema }), controller.listOperatorSlots);
  router.get('/:slotId', controller.getOperatorSlotById);
  router.post('/', validateRequest(slotMutationBodySchema), controller.createSlot);
  router.patch('/:slotId', validateRequest(slotMutationBodySchema), controller.updateSlot);
  router.delete('/:slotId', controller.deleteSlot);

  return router;
}
