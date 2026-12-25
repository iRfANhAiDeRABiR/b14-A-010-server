import { z } from 'zod';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const operatorAnalyticsQuerySchema = z.object({
  dateFrom: z.string().trim().regex(DATE_PATTERN, 'dateFrom must be YYYY-MM-DD.').optional(),
  dateTo: z.string().trim().regex(DATE_PATTERN, 'dateTo must be YYYY-MM-DD.').optional(),
  groupBy: z.enum(['day', 'week', 'month']).default('month'),
});

export type OperatorAnalyticsQueryInput = z.infer<typeof operatorAnalyticsQuerySchema>;

export const adminAnalyticsQuerySchema = z.object({
  startDate: z.string().trim().regex(DATE_PATTERN, 'startDate must be YYYY-MM-DD.').optional(),
  endDate: z.string().trim().regex(DATE_PATTERN, 'endDate must be YYYY-MM-DD.').optional(),
  interval: z.enum(['day', 'week', 'month']).default('month'),
  timezone: z.string().trim().max(60).default('Asia/Dhaka'),
});

export type AdminAnalyticsQueryInput = z.infer<typeof adminAnalyticsQuerySchema>;
