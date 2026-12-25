import { z } from 'zod';

import {
  CONSULTATION_MODES,
  VERIFICATION_DOCUMENT_CATEGORIES,
} from '../../constants/app.constants.js';

const CURRENT_YEAR = new Date().getFullYear();

export const qualificationEntrySchema = z.object({
  degree: z.string().trim().min(1, 'Degree is required.').max(80),
  specialization: z.string().trim().max(100).optional(),
  institution: z.string().trim().min(1, 'Institution is required.').max(150),
  year: z
    .number({ error: 'Completion year is required.' })
    .int()
    .min(1960, 'Year must be 1960 or later.')
    .max(CURRENT_YEAR, `Year cannot be later than ${CURRENT_YEAR}.`),
});

export const uploadDocumentCategorySchema = z.object({
  category: z.enum(VERIFICATION_DOCUMENT_CATEGORIES, {
    error: 'Select a valid credential document category.',
  }),
});

export const submitOperatorApplicationSchema = z.object({
  professionalTitle: z
    .string({ error: 'Professional title is required.' })
    .trim()
    .min(2, 'Professional title must be at least 2 characters.')
    .max(80),
  departmentId: z
    .string({ error: 'Department is required.' })
    .trim()
    .min(1, 'Department is required.')
    .max(120),
  specialization: z
    .string({ error: 'Specialization is required.' })
    .trim()
    .min(2, 'Specialization must be at least 2 characters.')
    .max(100),
  qualifications: z
    .array(qualificationEntrySchema)
    .min(1, 'Add at least one medical qualification.')
    .max(15),
  experience: z
    .number({ error: 'Years of experience is required.' })
    .min(0, 'Experience cannot be negative.')
    .max(65, 'Experience cannot exceed 65 years.'),
  registrationNumber: z
    .string({ error: 'Medical registration number is required.' })
    .trim()
    .min(3, 'Medical registration number must be at least 3 characters.')
    .max(60)
    .regex(/^[A-Za-z0-9\s\-/]+$/, 'Use letters, numbers, hyphens, or slashes only.'),
  clinicId: z.string().trim().max(120).nullable().optional(),
  clinicRequestName: z.string().trim().max(120).optional(),
  clinicAddress: z.string().trim().max(200).optional(),
  city: z.string({ error: 'City is required.' }).trim().min(1, 'City is required.').max(80),
  consultationFee: z
    .number({ error: 'Consultation fee is required.' })
    .int('Consultation fee must be a whole number in BDT.')
    .min(0, 'Consultation fee cannot be negative.')
    .max(100_000, 'Consultation fee cannot exceed 100,000 BDT.'),
  consultationModes: z
    .array(z.enum(CONSULTATION_MODES))
    .min(1, 'Select at least one consultation mode.'),
  medicalConditions: z.array(z.string().trim().min(1).max(80)).max(25).optional().default([]),
  biography: z
    .string({ error: 'Professional biography is required.' })
    .trim()
    .min(20, 'Professional biography must be at least 20 characters.')
    .max(1500, 'Professional biography must be 1500 characters or fewer.'),
  documentIds: z
    .array(z.string().trim().min(1))
    .min(1, 'Attach at least one verification document.')
    .max(10),
});

export type SubmitOperatorApplicationInput = z.infer<typeof submitOperatorApplicationSchema>;
