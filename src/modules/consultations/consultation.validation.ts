import { z } from 'zod';

import {
  APPOINTMENT_STATUSES,
  ATTENDANCE_STATUSES,
  CONSULTATION_MODES,
  CONSULTATION_PROGRESS_STATUSES,
} from '../../constants/app.constants.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const operatorQueueQuerySchema = z.object({
  date: z.string().trim().regex(DATE_PATTERN, 'date must be YYYY-MM-DD.').optional(),
  dateFrom: z.string().trim().regex(DATE_PATTERN, 'dateFrom must be YYYY-MM-DD.').optional(),
  dateTo: z.string().trim().regex(DATE_PATTERN, 'dateTo must be YYYY-MM-DD.').optional(),
  search: z.string().trim().max(120).optional(),
  appointmentStatus: z.enum(APPOINTMENT_STATUSES).optional(),
  consultationProgress: z.enum(CONSULTATION_PROGRESS_STATUSES).optional(),
  attendance: z.enum(ATTENDANCE_STATUSES).optional(),
  mode: z.enum(CONSULTATION_MODES).optional(),
  sort: z.enum(['earliest', 'latest']).default('earliest'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type OperatorQueueQueryInput = z.infer<typeof operatorQueueQuerySchema>;

export const operatorQueueSummaryQuerySchema = z.object({
  date: z.string().trim().regex(DATE_PATTERN, 'date must be YYYY-MM-DD.').optional(),
});

export type OperatorQueueSummaryQueryInput = z.infer<typeof operatorQueueSummaryQuerySchema>;

export const updateAttendanceSchema = z.object({
  attendance: z.enum(['Present', 'Absent']),
  version: z.union([z.number().int().min(1), z.string().trim().min(1)]).optional(),
});

export type UpdateAttendanceInput = z.infer<typeof updateAttendanceSchema>;

export const updateProgressSchema = z.object({
  consultationProgress: z.enum(['In-Progress', 'Completed']),
  version: z.union([z.number().int().min(1), z.string().trim().min(1)]).optional(),
});

export type UpdateProgressInput = z.infer<typeof updateProgressSchema>;

export const prescriptionMedicineSchema = z.object({
  name: z.string().trim().min(1, 'Medicine name is required.').max(140),
  strength: z.string().trim().max(60).optional(),
  dose: z.string().trim().max(80).optional(),
  frequency: z.string().trim().max(80).optional(),
  duration: z.string().trim().max(80).optional(),
  route: z.string().trim().max(60).optional(),
  instructions: z.string().trim().max(300).optional(),
});

export const prescriptionDraftSchema = z.object({
  clinicalAssessment: z.string().trim().max(2000).optional(),
  medicines: z.array(prescriptionMedicineSchema).max(30).default([]),
  additionalInstructions: z.string().trim().max(2000).optional(),
  followUpDate: z
    .string()
    .trim()
    .regex(DATE_PATTERN, 'followUpDate must be YYYY-MM-DD.')
    .optional(),
  followUpInstructions: z.string().trim().max(1000).optional(),
});

export type PrescriptionDraftInput = z.infer<typeof prescriptionDraftSchema>;

export const issuePrescriptionSchema = prescriptionDraftSchema.superRefine((data, ctx) => {
  if (!data.clinicalAssessment?.trim() && data.medicines.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['medicines'],
      message: 'Provide a clinical assessment or at least one prescribed medicine before issuing.',
    });
  }
});

export type IssuePrescriptionInput = z.infer<typeof issuePrescriptionSchema>;

export const saveConsultationNotesSchema = z.object({
  consultationSummary: z
    .string()
    .trim()
    .min(3, 'Consultation summary must be at least 3 characters.')
    .max(2000),
  clinicalObservations: z.string().trim().max(2000).optional(),
  patientInstructions: z.string().trim().max(2000).optional(),
  followUpNotes: z.string().trim().max(1000).optional(),
  visibility: z.enum(['patient_visible', 'doctor_draft']).default('patient_visible'),
});

export type SaveConsultationNotesInput = z.infer<typeof saveConsultationNotesSchema>;

export const uploadNoteAttachmentFieldsSchema = z.object({
  summary: z.string().trim().max(500).optional(),
  visibility: z.enum(['patient_visible', 'doctor_draft']).default('patient_visible'),
});
