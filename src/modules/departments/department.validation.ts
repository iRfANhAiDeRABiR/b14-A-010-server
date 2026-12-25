import { z } from 'zod';

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const optionalBooleanQuerySchema = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((val) => (typeof val === 'boolean' ? val : val === 'true'))
  .optional();

export const adminDepartmentsQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  isActive: optionalBooleanQuerySchema,
  sort: z.enum(['name_asc', 'newest']).default('name_asc'),
});

export type AdminDepartmentsQueryInput = z.infer<typeof adminDepartmentsQuerySchema>;

export const createDepartmentSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Department name must be at least 2 characters.')
    .max(80, 'Department name cannot exceed 80 characters.'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Department slug must be at least 2 characters.')
    .max(90, 'Department slug cannot exceed 90 characters.')
    .regex(SLUG_REGEX, 'Slug must use lowercase letters, numbers, and hyphens only.'),
  description: z
    .string()
    .trim()
    .min(10, 'Description must be at least 10 characters.')
    .max(500, 'Description cannot exceed 500 characters.'),
  icon: z.string().trim().min(1).max(40).default('stethoscope'),
  isActive: z.boolean().default(true),
});

export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;

export const updateDepartmentSchema = createDepartmentSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update a department.',
  });

export type UpdateDepartmentInput = z.infer<typeof updateDepartmentSchema>;
