import { z } from 'zod';

const PHONE_CHAR_PATTERN = /^\+?[\d\s().-]+$/;

export const updateProfileSchema = z.object({
  name: z
    .string({ error: 'Full name is required.' })
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(100, 'Full name must be 100 characters or fewer.'),
  phone: z
    .string()
    .trim()
    .max(24, 'Phone number must be 24 characters or fewer.')
    .optional()
    .default('')
    .refine(
      (value) => {
        if (!value) {
          return true;
        }
        if (!PHONE_CHAR_PATTERN.test(value)) {
          return false;
        }
        const digits = value.replace(/\D/g, '').length;
        return digits >= 7 && digits <= 15;
      },
      {
        message: 'Enter a valid phone number (7 to 15 digits).',
      },
    ),
  bio: z
    .string()
    .trim()
    .max(800, 'Biography must be 800 characters or fewer.')
    .optional()
    .default(''),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
