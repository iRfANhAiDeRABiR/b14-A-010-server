import { z } from 'zod';

import { PAYMENT_GATEWAY_STATUSES, PAYMENT_STATUSES } from '../../constants/app.constants.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const initiatePaymentSchema = z.object({
  appointmentId: z.string().trim().min(1, 'appointmentId is required.'),
});

export type InitiatePaymentInput = z.infer<typeof initiatePaymentSchema>;

export const patientPaymentsQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  gatewayStatus: z.enum(PAYMENT_GATEWAY_STATUSES).optional(),
  dateFrom: z.string().trim().regex(DATE_PATTERN, 'dateFrom must be YYYY-MM-DD.').optional(),
  dateTo: z.string().trim().regex(DATE_PATTERN, 'dateTo must be YYYY-MM-DD.').optional(),
  sort: z.enum(['newest', 'oldest', 'amount_desc', 'amount_asc']).default('newest'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export type PatientPaymentsQueryInput = z.infer<typeof patientPaymentsQuerySchema>;

export const adminTransactionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  search: z.string().trim().max(120).optional(),
  status: z.enum(['Successful', 'Pending', 'Failed', 'Cancelled', 'Refunded']).optional(),
  gateway: z.string().trim().max(60).optional(),
  minAmount: z.coerce.number().finite().min(0).optional(),
  maxAmount: z.coerce.number().finite().min(0).optional(),
  startDate: z.string().trim().regex(DATE_PATTERN, 'startDate must be YYYY-MM-DD.').optional(),
  endDate: z.string().trim().regex(DATE_PATTERN, 'endDate must be YYYY-MM-DD.').optional(),
  sort: z.enum(['newest', 'oldest', 'amount_desc', 'amount_asc']).default('newest'),
});

export type AdminTransactionsQueryInput = z.infer<typeof adminTransactionsQuerySchema>;
