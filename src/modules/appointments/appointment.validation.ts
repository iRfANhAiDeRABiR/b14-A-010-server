import { z } from 'zod';

import {
  APPOINTMENT_STATUSES,
  CONSULTATION_MODES,
  PAYMENT_STATUSES,
} from '../../constants/app.constants.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const createAppointmentSchema = z.object({
  slotId: z.string().trim().min(1, 'A valid consultation slot must be selected.'),
  symptoms: z
    .string()
    .trim()
    .min(5, 'Please describe your symptoms (at least 5 characters).')
    .max(1500, 'Symptoms cannot exceed 1500 characters.'),
  medicalHistory: z
    .string()
    .trim()
    .max(2000, 'Medical history cannot exceed 2000 characters.')
    .optional(),
});

export type CreateAppointmentInput = z.infer<typeof createAppointmentSchema>;

export const patientAppointmentsQuerySchema = z.object({
  group: z.enum(['all', 'upcoming', 'pending_payment', 'completed', 'cancelled']).default('all'),
  search: z.string().trim().max(120).optional(),
  status: z.enum(APPOINTMENT_STATUSES).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  mode: z.enum(CONSULTATION_MODES).optional(),
  dateFrom: z.string().trim().regex(DATE_PATTERN, 'dateFrom must be YYYY-MM-DD.').optional(),
  dateTo: z.string().trim().regex(DATE_PATTERN, 'dateTo must be YYYY-MM-DD.').optional(),
  sort: z.enum(['upcoming', 'recent', 'oldest']).default('upcoming'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export type PatientAppointmentsQueryInput = z.infer<typeof patientAppointmentsQuerySchema>;

export const adminAppointmentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  search: z.string().trim().max(120).optional(),
  status: z.enum(APPOINTMENT_STATUSES).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  department: z.string().trim().max(80).optional(),
  consultationType: z.enum(CONSULTATION_MODES).optional(),
  startDate: z.string().trim().regex(DATE_PATTERN, 'startDate must be YYYY-MM-DD.').optional(),
  endDate: z.string().trim().regex(DATE_PATTERN, 'endDate must be YYYY-MM-DD.').optional(),
  sort: z
    .enum(['newest', 'oldest', 'date_asc', 'date_desc', 'fee_desc', 'fee_asc'])
    .default('newest'),
});

export type AdminAppointmentsQueryInput = z.infer<typeof adminAppointmentsQuerySchema>;
