import { z } from 'zod';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const submitContactTicketSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Name is required.')
    .max(100, 'Name cannot exceed 100 characters.'),
  email: z
    .string()
    .trim()
    .email('Please provide a valid email address.')
    .max(254, 'Email cannot exceed 254 characters.'),
  subject: z
    .string()
    .trim()
    .min(1, 'Subject is required.')
    .max(150, 'Subject cannot exceed 150 characters.'),
  message: z
    .string()
    .trim()
    .min(1, 'Please enter a message describing your request.')
    .max(2000, 'Message cannot exceed 2000 characters.'),
});

export type SubmitContactTicketInput = z.infer<typeof submitContactTicketSchema>;

export const adminTicketsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  search: z.string().trim().max(120).optional(),
  status: z.enum(['open', 'in-progress', 'resolved', 'Open', 'In Progress', 'Resolved']).optional(),
  startDate: z.string().trim().regex(DATE_PATTERN, 'startDate must be YYYY-MM-DD.').optional(),
  endDate: z.string().trim().regex(DATE_PATTERN, 'endDate must be YYYY-MM-DD.').optional(),
  sort: z.enum(['newest', 'oldest', 'updated_desc']).default('newest'),
});

export type AdminTicketsQueryInput = z.infer<typeof adminTicketsQuerySchema>;

export const updateTicketStatusSchema = z.object({
  status: z.enum(['open', 'in-progress', 'resolved', 'Open', 'In Progress', 'Resolved']),
  note: z.string().trim().max(1000, 'Note cannot exceed 1000 characters.').optional(),
});

export type UpdateTicketStatusInput = z.infer<typeof updateTicketStatusSchema>;
