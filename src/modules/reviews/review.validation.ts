import { z } from 'zod';

export const createReviewSchema = z.object({
  rating: z
    .number()
    .int('Rating must be a whole number between 1 and 5.')
    .min(1, 'Rating must be at least 1 star.')
    .max(5, 'Rating cannot exceed 5 stars.'),
  comment: z
    .string()
    .trim()
    .max(1000, 'Review comment cannot exceed 1000 characters.')
    .optional()
    .default(''),
});

export type CreateReviewInput = z.infer<typeof createReviewSchema>;

export const doctorReviewsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(20).default(5),
  sort: z.enum(['recent', 'highest', 'lowest']).default('recent'),
});

export type DoctorReviewsQueryInput = z.infer<typeof doctorReviewsQuerySchema>;
