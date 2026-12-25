import type { Request, Response } from 'express';

import { ERROR_CODES } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import { getValidatedData } from '../../middlewares/validateRequest.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import {
  createPaymentGatewayService,
  type PaymentGatewayServiceDependencies,
} from './payment.service.js';
import type { InitiatePaymentInput } from './payment.validation.js';

function getAuthenticatedUser(req: Request) {
  if (!req.user?.id) {
    throw new AppError(401, 'Authentication required.', ERROR_CODES.SESSION_EXPIRED);
  }
  return req.user;
}

function readGatewayField(req: Request, key: string): string {
  const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
    string,
    unknown
  >;
  const queryObj = req.query as Record<string, unknown>;
  const raw = bodyObj[key] ?? queryObj[key];
  return typeof raw === 'string' ? raw : '';
}

export function createPaymentGatewayController(deps: PaymentGatewayServiceDependencies = {}) {
  const service = createPaymentGatewayService(deps);

  return {
    initiatePayment: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const { body } = getValidatedData<InitiatePaymentInput>(res);
      const rawKey = req.header('Idempotency-Key') ?? req.header('idempotency-key');

      const result = await service.initiatePayment({
        patientUserId: user.id,
        appointmentId: (body ?? (req.body as InitiatePaymentInput)).appointmentId,
        idempotencyKey: rawKey ?? undefined,
      });

      sendResponse(res, {
        statusCode: 201,
        message: 'Payment session created.',
        data: result,
      });
    }),

    getPaymentStatus: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const reference = String(req.params.reference ?? '');
      const status = await service.getPaymentStatusByReference(user.id, reference);

      sendResponse(res, {
        statusCode: 200,
        message: 'Payment status retrieved successfully.',
        data: status,
      });
    }),

    // SSLCommerz Gateway Callbacks (No browser cookie dependency — server-to-server validated)
    handleSuccessCallback: catchAsync(async (req: Request, res: Response) => {
      const tranId = readGatewayField(req, 'tran_id');
      const valId = readGatewayField(req, 'val_id');
      const result = await service.handleGatewaySuccessOrIpn({ tranId, valId });
      res.redirect(302, result.redirectUrl);
    }),

    handleFailCallback: catchAsync(async (req: Request, res: Response) => {
      const tranId = readGatewayField(req, 'tran_id');
      const result = await service.handleGatewayFail(tranId);
      res.redirect(302, result.redirectUrl);
    }),

    handleCancelCallback: catchAsync(async (req: Request, res: Response) => {
      const tranId = readGatewayField(req, 'tran_id');
      const result = await service.handleGatewayCancel(tranId);
      res.redirect(302, result.redirectUrl);
    }),

    handleIpnWebhook: catchAsync(async (req: Request, res: Response) => {
      const tranId = readGatewayField(req, 'tran_id');
      const valId = readGatewayField(req, 'val_id');
      const result = await service.handleGatewaySuccessOrIpn({ tranId, valId });

      sendResponse(res, {
        statusCode: 200,
        message: result.verified
          ? 'IPN transaction verified.'
          : 'IPN transaction processed without verification.',
        data: { verified: result.verified, paymentReference: result.paymentReference },
      });
    }),
  };
}
