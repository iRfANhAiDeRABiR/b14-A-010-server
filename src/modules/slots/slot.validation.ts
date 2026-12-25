import { z } from 'zod';

import { CONSULTATION_MODES, SLOT_STATUSES } from '../../constants/app.constants.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_PATTERN = /^\d{4}-\d{2}$/;
const TIME_PATTERN = /^\d{2}:\d{2}$/;

export const slotMutationBodySchema = z.object({
  date: z.string().trim().regex(DATE_PATTERN, 'Date must be in YYYY-MM-DD format.'),
  startTime: z.string().trim().regex(TIME_PATTERN, 'Start time must be in 24-hour HH:mm format.'),
  endTime: z.string().trim().regex(TIME_PATTERN, 'End time must be in 24-hour HH:mm format.'),
  consultationFee: z
    .number()
    .finite()
    .min(0, 'Consultation fee cannot be negative.')
    .max(100000, 'Consultation fee cannot exceed 100,000 BDT.'),
  consultationMode: z.enum(CONSULTATION_MODES),
});

export type SlotMutationInput = z.infer<typeof slotMutationBodySchema>;

export const slotListQuerySchema = z.object({
  date: z.string().trim().regex(DATE_PATTERN, 'Date must be in YYYY-MM-DD format.').optional(),
  dateFrom: z
    .string()
    .trim()
    .regex(DATE_PATTERN, 'dateFrom must be in YYYY-MM-DD format.')
    .optional(),
  dateTo: z.string().trim().regex(DATE_PATTERN, 'dateTo must be in YYYY-MM-DD format.').optional(),
  consultationMode: z.enum(CONSULTATION_MODES).optional(),
  status: z.enum(SLOT_STATUSES).optional(),
  sort: z.enum(['earliest', 'latest', 'fee_asc', 'fee_desc']).default('earliest'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(20),
});

export type SlotListQueryInput = z.infer<typeof slotListQuerySchema>;

export const slotSummaryQuerySchema = z.object({
  dateFrom: z
    .string()
    .trim()
    .regex(DATE_PATTERN, 'dateFrom must be in YYYY-MM-DD format.')
    .optional(),
  dateTo: z.string().trim().regex(DATE_PATTERN, 'dateTo must be in YYYY-MM-DD format.').optional(),
});

export type SlotSummaryQueryInput = z.infer<typeof slotSummaryQuerySchema>;

export const doctorAvailabilityQuerySchema = z.object({
  date: z.string().trim().regex(DATE_PATTERN, 'date must be in YYYY-MM-DD format.'),
  mode: z.enum(CONSULTATION_MODES).optional(),
});

export type DoctorAvailabilityQueryInput = z.infer<typeof doctorAvailabilityQuerySchema>;

export const doctorMonthlyAvailabilityQuerySchema = z.object({
  month: z.string().trim().regex(MONTH_PATTERN, 'month must be in YYYY-MM format.'),
  mode: z.enum(CONSULTATION_MODES).optional(),
});

export type DoctorMonthlyAvailabilityQueryInput = z.infer<
  typeof doctorMonthlyAvailabilityQuerySchema
>;
