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
import {
  createPaymentHistoryService,
  type PaymentHistoryServiceDependencies,
} from './paymentHistory.service.js';
import type {
  AdminTransactionsQueryInput,
  InitiatePaymentInput,
  PatientPaymentsQueryInput,
} from './payment.validation.js';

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

function sanitizePdfFilename(rawName: string): string {
  return rawName.replace(/["\\\r\n;]/g, '_').slice(0, 120) || 'CareSync-Invoice.pdf';
}

export function createPaymentHistoryController(deps: PaymentHistoryServiceDependencies = {}) {
  const service = createPaymentHistoryService(deps);

  return {
    getPatientSummary: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const summary = await service.getPatientPaymentSummary(user.id);
      sendResponse(res, {
        statusCode: 200,
        message: 'Payment summary retrieved successfully.',
        data: summary,
      });
    }),

    listPatientPayments: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const { query } = getValidatedData<unknown, PatientPaymentsQueryInput>(res);
      const result = await service.listPatientPayments(
        user.id,
        query ?? { sort: 'newest', page: 1, limit: 10 },
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Transactions retrieved successfully.',
        data: result.data,
        meta: result.meta,
      });
    }),

    getPatientPaymentDetails: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const paymentId = String(req.params.paymentId ?? '');
      const details = await service.getPatientPaymentDetails(user.id, paymentId);

      sendResponse(res, {
        statusCode: 200,
        message: 'Payment details retrieved successfully.',
        data: details,
      });
    }),

    getConsultationInvoice: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const paymentId = String(req.params.paymentId ?? '');
      const invoice = await service.getConsultationInvoice({
        callerUserId: user.id,
        callerRole: user.role,
        identifier: paymentId,
      });

      sendResponse(res, {
        statusCode: 200,
        message: 'Consultation invoice retrieved successfully.',
        data: invoice,
      });
    }),

    downloadPaymentReceipt: catchAsync(async (req: Request, res: Response) => {
      const user = getAuthenticatedUser(req);
      const paymentId = String(req.params.paymentId ?? '');
      const { buffer, filename } = await service.downloadPaymentReceiptPdf({
        callerUserId: user.id,
        callerRole: user.role,
        identifier: paymentId,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', String(buffer.byteLength));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${sanitizePdfFilename(filename)}"`,
      );
      res.status(200).send(buffer);
    }),

    listAdminTransactions: catchAsync(async (_req: Request, res: Response) => {
      const { query } = getValidatedData<unknown, AdminTransactionsQueryInput>(res);
      const result = await service.listAdminTransactions(
        query ?? { page: 1, limit: 10, sort: 'newest' },
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Platform transactions retrieved successfully.',
        data: result.data,
        meta: result.meta,
        summary: result.summary,
      });
    }),

    getAdminTransactionDetails: catchAsync(async (req: Request, res: Response) => {
      const transactionId = String(req.params.transactionId ?? '');
      const details = await service.getAdminTransactionDetails(transactionId);

      sendResponse(res, {
        statusCode: 200,
        message: 'Transaction details retrieved successfully.',
        data: details,
      });
    }),
  };
}
