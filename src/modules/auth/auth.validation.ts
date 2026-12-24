import { z } from 'zod';

import { AUTH_DEFAULTS } from '../../constants/app.constants.js';

function isValidHttpImageUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

export const publicRoleSchema = z.enum(['patient', 'operator'], {
  error: 'Please select Patient or Doctor / Operator role.',
});

export const registrationPasswordSchema = z
  .string({ error: 'Password is required.' })
  .min(
    AUTH_DEFAULTS.MIN_PASSWORD_LENGTH,
    `Password must be at least ${AUTH_DEFAULTS.MIN_PASSWORD_LENGTH} characters long.`,
  )
  .refine(
    (val) => Buffer.byteLength(val, 'utf8') <= AUTH_DEFAULTS.MAX_PASSWORD_BYTES,
    `Password must not exceed ${AUTH_DEFAULTS.MAX_PASSWORD_BYTES} bytes.`,
  )
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter.')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter.');

export const registerSchema = z.object({
  name: z
    .string({ error: 'Full name is required.' })
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(100, 'Full name must not exceed 100 characters.'),
  email: z
    .string({ error: 'Email address is required.' })
    .trim()
    .min(1, 'Email address is required.')
    .max(254, 'Email address must not exceed 254 characters.')
    .email('Please enter a valid email address.')
    .transform((val) => val.toLowerCase()),
  password: registrationPasswordSchema,
  role: publicRoleSchema,
  profileImage: z
    .string({ error: 'Profile image URL is required.' })
    .trim()
    .min(1, 'Profile image URL is required.')
    .max(1024, 'Profile image URL is too long.')
    .refine(isValidHttpImageUrl, 'Profile image must be a valid HTTP or HTTPS URL.'),
});

export const loginSchema = z.object({
  email: z
    .string({ error: 'Email address is required.' })
    .trim()
    .min(1, 'Email address is required.')
    .email('Please enter a valid email address.')
    .transform((val) => val.toLowerCase()),
  password: z
    .string({ error: 'Password is required.' })
    .min(1, 'Password is required.')
    .max(AUTH_DEFAULTS.MAX_PASSWORD_BYTES, 'Invalid email or password.'),
});

export const googleAuthSchema = z.object({
  credential: z
    .string({ error: 'Google identity credential is required.' })
    .trim()
    .min(20, 'Invalid Google identity credential.')
    .max(4096, 'Invalid Google identity credential.'),
  role: publicRoleSchema.optional(),
});
