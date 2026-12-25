import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../middlewares/authenticate.js';
import { authorize } from '../../middlewares/authorize.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { USER_ROLE } from '../users/user.constants.js';
import { createPaymentGatewayController } from './payment.controller.js';
import type { PaymentGatewayServiceDependencies } from './payment.service.js';
import { initiatePaymentSchema } from './payment.validation.js';

export interface PaymentRouterOptions {
  authenticateMiddleware?: RequestHandler;
  serviceDeps?: PaymentGatewayServiceDependencies;
}

export function createPaymentRouter(options: PaymentRouterOptions = {}): Router {
  const router = Router();
  const authMiddleware = options.authenticateMiddleware ?? defaultAuthenticate;
  const gatewayController = createPaymentGatewayController(options.serviceDeps);

  // Public SSLCommerz Gateway Callbacks (verified strictly server-to-server via Validation API)
  router.post('/success', gatewayController.handleSuccessCallback);
  router.post('/fail', gatewayController.handleFailCallback);
  router.post('/cancel', gatewayController.handleCancelCallback);
  router.post('/ipn', gatewayController.handleIpnWebhook);

  // Authenticated Patient Payment Initiation & Verification Status
  router.post(
    '/initiate',
    authMiddleware,
    authorize(USER_ROLE.PATIENT),
    validateRequest(initiatePaymentSchema),
    gatewayController.initiatePayment,
  );
  router.get(
    '/status/:reference',
    authMiddleware,
    authorize(USER_ROLE.PATIENT),
    gatewayController.getPaymentStatus,
  );

  return router;
}
