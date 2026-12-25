import { z } from 'zod';

import {
  ACCOUNT_STATUSES,
  DOCTOR_APPLICATION_STATUSES,
  USER_ROLES,
} from '../../constants/app.constants.js';

export const adminUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  sort: z.enum(['newest', 'oldest', 'name_asc', 'name_desc']).default('newest'),
  search: z.string().trim().max(120).optional(),
  role: z.enum(USER_ROLES).optional(),
  status: z.enum(ACCOUNT_STATUSES).optional(),
});

export type AdminUsersQueryInput = z.infer<typeof adminUsersQuerySchema>;

export const changeUserRoleSchema = z.object({
  role: z.enum(USER_ROLES),
});

export type ChangeUserRoleInput = z.infer<typeof changeUserRoleSchema>;

export const updateUserStatusSchema = z
  .object({
    status: z.enum(ACCOUNT_STATUSES),
    reason: z.string().trim().max(500, 'Reason cannot exceed 500 characters.').optional(),
  })
  .superRefine((data, ctx) => {
    if (data.status === 'suspended' && (!data.reason || data.reason.trim().length < 5)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'A clear suspension reason (at least 5 characters) is required.',
      });
    }
  });

export type UpdateUserStatusInput = z.infer<typeof updateUserStatusSchema>;

const optionalBooleanQuerySchema = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    return val === 'true';
  })
  .optional();

export const adminDoctorsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  sort: z.enum(['newest', 'oldest', 'name_asc', 'experience_desc']).default('newest'),
  applicationStatus: z.enum(DOCTOR_APPLICATION_STATUSES).optional(),
  search: z.string().trim().max(120).optional(),
  departmentId: z.string().trim().max(120).optional(),
  isVerified: optionalBooleanQuerySchema,
  accountStatus: z.enum(ACCOUNT_STATUSES).optional(),
});

export type AdminDoctorsQueryInput = z.infer<typeof adminDoctorsQuerySchema>;

export const approveDoctorSchema = z.object({
  reviewedChecklist: z.literal(true, {
    error: 'You must confirm the credential review checklist before approving.',
  }),
});

export type ApproveDoctorInput = z.infer<typeof approveDoctorSchema>;

export const rejectDoctorSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, 'Rejection reason must be at least 10 characters.')
    .max(1000, 'Rejection reason cannot exceed 1000 characters.'),
});

export type RejectDoctorInput = z.infer<typeof rejectDoctorSchema>;

export const verifyDoctorSchema = z.object({
  isVerified: z.boolean(),
  reason: z.string().trim().max(500, 'Reason cannot exceed 500 characters.').optional(),
});

export type VerifyDoctorInput = z.infer<typeof verifyDoctorSchema>;
