import bcrypt from 'bcryptjs';

import { AUTH_DEFAULTS, ERROR_CODES } from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';

export function validatePasswordStrength(password: string): void {
  if (typeof password !== 'string' || password.length < AUTH_DEFAULTS.MIN_PASSWORD_LENGTH) {
    throw AppError.badRequest(
      `Password must be at least ${AUTH_DEFAULTS.MIN_PASSWORD_LENGTH} characters long.`,
      ERROR_CODES.VALIDATION_ERROR,
    );
  }

  if (Buffer.byteLength(password, 'utf8') > AUTH_DEFAULTS.MAX_PASSWORD_BYTES) {
    throw AppError.badRequest(
      `Password must not exceed ${AUTH_DEFAULTS.MAX_PASSWORD_BYTES} bytes.`,
      ERROR_CODES.VALIDATION_ERROR,
    );
  }

  if (!/[A-Z]/.test(password)) {
    throw AppError.badRequest(
      'Password must include at least one uppercase letter.',
      ERROR_CODES.VALIDATION_ERROR,
    );
  }

  if (!/[a-z]/.test(password)) {
    throw AppError.badRequest(
      'Password must include at least one lowercase letter.',
      ERROR_CODES.VALIDATION_ERROR,
    );
  }
}

export async function hashPassword(plainPassword: string): Promise<string> {
  validatePasswordStrength(plainPassword);
  return bcrypt.hash(plainPassword, AUTH_DEFAULTS.BCRYPT_SALT_ROUNDS);
}

export async function comparePassword(
  plainPassword: string,
  hashedPassword: string | null | undefined,
): Promise<boolean> {
  if (!plainPassword || !hashedPassword) {
    return false;
  }

  if (Buffer.byteLength(plainPassword, 'utf8') > AUTH_DEFAULTS.MAX_PASSWORD_BYTES) {
    return false;
  }

  return bcrypt.compare(plainPassword, hashedPassword);
}
