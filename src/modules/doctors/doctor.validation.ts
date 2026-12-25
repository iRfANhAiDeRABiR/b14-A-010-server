import { z } from 'zod';

import { CONSULTATION_MODES } from '../../constants/app.constants.js';

export const DOCTOR_SORT_OPTIONS = [
  'rating',
  'fee_asc',
  'fee_desc',
  'experience_desc',
  'reviews_desc',
] as const;

const optionalFiniteNumber = z.preprocess((val) => {
  if (val === '' || val === undefined || val === null) return undefined;
  return val;
}, z.coerce.number().finite().optional());

export const doctorSearchQuerySchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    condition: z.string().trim().max(100).optional(),
    department: z.string().trim().max(80).optional(),
    location: z.string().trim().max(80).optional(),
    clinicId: z.string().trim().max(80).optional(),
    excludeId: z.string().trim().max(80).optional(),
    minFee: optionalFiniteNumber.refine((v) => v === undefined || (v >= 0 && v <= 1_000_000), {
      message: 'Minimum fee must be between 0 and 1,000,000 BDT.',
    }),
    maxFee: optionalFiniteNumber.refine((v) => v === undefined || (v >= 0 && v <= 1_000_000), {
      message: 'Maximum fee must be between 0 and 1,000,000 BDT.',
    }),
    mode: z.enum(CONSULTATION_MODES).optional(),
    minRating: optionalFiniteNumber.refine((v) => v === undefined || (v >= 1 && v <= 5), {
      message: 'Minimum rating must be between 1 and 5.',
    }),
    sort: z.enum(DOCTOR_SORT_OPTIONS).default('rating'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(48).default(12),
  })
  .superRefine((data, ctx) => {
    if (
      typeof data.minFee === 'number' &&
      typeof data.maxFee === 'number' &&
      data.minFee > data.maxFee
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['minFee'],
        message: 'Minimum consultation fee cannot exceed maximum fee.',
      });
    }
  });

export type DoctorSearchQueryInput = z.infer<typeof doctorSearchQuerySchema>;

export const featuredDoctorsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(12).default(4),
});

export type FeaturedDoctorsQueryInput = z.infer<typeof featuredDoctorsQuerySchema>;

export const relatedDoctorsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(12).default(4),
});

export type RelatedDoctorsQueryInput = z.infer<typeof relatedDoctorsQuerySchema>;

export const doctorSuggestionsQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .min(2, 'Search query must be at least 2 characters.')
    .max(80, 'Search query cannot exceed 80 characters.'),
  limit: z.coerce.number().int().min(1).max(12).default(6),
});

export type DoctorSuggestionsQueryInput = z.infer<typeof doctorSuggestionsQuerySchema>;
