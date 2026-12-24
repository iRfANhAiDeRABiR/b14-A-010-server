import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';

import {
  AUTH_DEFAULTS,
  ERROR_CODES,
  USER_ROLES,
  type UserRole,
} from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  tokenVersion: number;
}

export interface VerifiedAccessToken extends AccessTokenPayload {
  iat?: number;
  exp?: number;
}

export interface JwtSigningOptions {
  secret: string;
  expiresIn?: string;
}

const JWT_ALGORITHM = 'HS256' as const;

function assertValidSecret(secret: string): string {
  const trimmed = secret?.trim() ?? '';
  if (trimmed.length < AUTH_DEFAULTS.MIN_JWT_SECRET_LENGTH) {
    throw new AppError(
      500,
      'Authentication signing configuration is invalid.',
      ERROR_CODES.INTERNAL_ERROR,
      undefined,
      false,
    );
  }
  return trimmed;
}

export function generateAccessToken(
  payload: AccessTokenPayload,
  options: JwtSigningOptions,
): string {
  const secret = assertValidSecret(options.secret);
  const expiresIn = (options.expiresIn ||
    AUTH_DEFAULTS.DEFAULT_JWT_EXPIRES_IN) as SignOptions['expiresIn'];

  return jwt.sign(
    {
      role: payload.role,
      tokenVersion: payload.tokenVersion,
    },
    secret,
    {
      subject: payload.sub,
      algorithm: JWT_ALGORITHM,
      expiresIn,
    },
  );
}

export function verifyAccessToken(token: string, secret: string): VerifiedAccessToken {
  const signingSecret = assertValidSecret(secret);

  if (!token || typeof token !== 'string' || !token.trim()) {
    throw new AppError(401, 'Authentication required.', ERROR_CODES.SESSION_EXPIRED);
  }

  let decoded: string | JwtPayload;
  try {
    decoded = jwt.verify(token, signingSecret, {
      algorithms: [JWT_ALGORITHM],
    });
  } catch {
    throw new AppError(
      401,
      'Your session has expired. Please sign in again.',
      ERROR_CODES.SESSION_EXPIRED,
    );
  }

  if (typeof decoded !== 'object' || decoded === null) {
    throw new AppError(
      401,
      'Your session has expired. Please sign in again.',
      ERROR_CODES.SESSION_EXPIRED,
    );
  }

  const sub = typeof decoded.sub === 'string' ? decoded.sub.trim() : '';
  const role = decoded.role as UserRole | undefined;
  const tokenVersion = decoded.tokenVersion;

  if (
    !sub ||
    !role ||
    !USER_ROLES.includes(role) ||
    typeof tokenVersion !== 'number' ||
    !Number.isInteger(tokenVersion) ||
    tokenVersion < 0
  ) {
    throw new AppError(
      401,
      'Your session has expired. Please sign in again.',
      ERROR_CODES.SESSION_EXPIRED,
    );
  }

  return {
    sub,
    role,
    tokenVersion,
    iat: decoded.iat,
    exp: decoded.exp,
  };
}
