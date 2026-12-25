import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../middlewares/authenticate.js';
import { authorize } from '../../middlewares/authorize.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { USER_ROLE } from '../users/user.constants.js';
import {
  createPaymentGatewayController,
  createPaymentHistoryController,
} from './payment.controller.js';
import type { PaymentGatewayServiceDependencies } from './payment.service.js';
import type { PaymentHistoryServiceDependencies } from './paymentHistory.service.js';
import {
  adminTransactionsQuerySchema,
  initiatePaymentSchema,
  patientPaymentsQuerySchema,
} from './payment.validation.js';

export interface PaymentRouterOptions {
  authenticateMiddleware?: RequestHandler;
  serviceDeps?: PaymentGatewayServiceDependencies;
  historyServiceDeps?: PaymentHistoryServiceDependencies;
}

export function createPaymentRouter(options: PaymentRouterOptions = {}): Router {
  const router = Router();
  const authMiddleware = options.authenticateMiddleware ?? defaultAuthenticate;
  const gatewayController = createPaymentGatewayController(options.serviceDeps);
  const historyController = createPaymentHistoryController(
    options.historyServiceDeps ??
      (options.serviceDeps
        ? { repo: options.serviceDeps.repo, getNow: options.serviceDeps.getNow }
        : undefined),
  );

  // Public SSLCommerz Gateway Callbacks (verified strictly server-to-server via Validation API)
  router.post('/success', gatewayController.handleSuccessCallback);
  router.post('/fail', gatewayController.handleFailCallback);
  router.post('/cancel', gatewayController.handleCancelCallback);
  router.post('/ipn', gatewayController.handleIpnWebhook);
  router.post('/sslcommerz/success', gatewayController.handleSuccessCallback);
  router.post('/sslcommerz/fail', gatewayController.handleFailCallback);
  router.post('/sslcommerz/cancel', gatewayController.handleCancelCallback);
  router.post('/sslcommerz/ipn', gatewayController.handleIpnWebhook);

  // Authenticated Patient Payment Initiation, Status & Financial Summary (static before :paymentId)
  router.post(
    '/initiate',
    authMiddleware,
    authorize(USER_ROLE.PATIENT),
    validateRequest(initiatePaymentSchema),
    gatewayController.initiatePayment,
  );
  router.get(
    '/summary',
    authMiddleware,
    authorize(USER_ROLE.PATIENT),
    historyController.getPatientSummary,
  );
  router.get(
    '/status/:reference',
    authMiddleware,
    authorize(USER_ROLE.PATIENT),
    gatewayController.getPaymentStatus,
  );

  // Patient Payment History & Details
  router.get(
    '/',
    authMiddleware,
    authorize(USER_ROLE.PATIENT),
    validateRequest({ query: patientPaymentsQuerySchema }),
    historyController.listPatientPayments,
  );
  router.get(
    '/:paymentId/invoice',
    authMiddleware,
    authorize(USER_ROLE.PATIENT, USER_ROLE.ADMIN),
    historyController.getConsultationInvoice,
  );
  router.get(
    '/:paymentId/receipt',
    authMiddleware,
    authorize(USER_ROLE.PATIENT, USER_ROLE.ADMIN),
    historyController.downloadPaymentReceipt,
  );
  router.get(
    '/:paymentId',
    authMiddleware,
    authorize(USER_ROLE.PATIENT),
    historyController.getPatientPaymentDetails,
  );

  return router;
}

export function createAdminTransactionRouter(
  options: { historyServiceDeps?: PaymentHistoryServiceDependencies } = {},
): Router {
  const router = Router();
  const historyController = createPaymentHistoryController(options.historyServiceDeps);

  router.get(
    '/',
    validateRequest({ query: adminTransactionsQuerySchema }),
    historyController.listAdminTransactions,
  );
  router.get('/:transactionId', historyController.getAdminTransactionDetails);

  return router;
}
