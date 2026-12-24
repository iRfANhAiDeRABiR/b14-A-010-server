import { OAuth2Client, type TokenPayload } from 'google-auth-library';

import { ERROR_CODES } from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';

export interface VerifiedGoogleIdentity {
  googleId: string;
  email: string;
  name: string;
  profileImage: string | null;
  emailVerified: boolean;
}

const VALID_GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

function isNetworkOrProviderUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const msg = error.message.toLowerCase();
  return (
    msg.includes('network') ||
    msg.includes('fetch') ||
    msg.includes('enotfound') ||
    msg.includes('econnrefused') ||
    msg.includes('timed out') ||
    msg.includes('certificate')
  );
}

export function mapVerifiedGooglePayload(
  payload: TokenPayload | undefined,
  expectedAudience: string,
): VerifiedGoogleIdentity {
  if (!payload) {
    throw new AppError(
      401,
      'Google sign-in could not be completed. Please try again.',
      ERROR_CODES.GOOGLE_AUTH_FAILED,
    );
  }

  if (payload.aud !== expectedAudience) {
    throw new AppError(
      401,
      'Google sign-in could not be completed. Please try again.',
      ERROR_CODES.GOOGLE_AUTH_FAILED,
    );
  }

  if (!payload.iss || !VALID_GOOGLE_ISSUERS.has(payload.iss)) {
    throw new AppError(
      401,
      'Google sign-in could not be completed. Please try again.',
      ERROR_CODES.GOOGLE_AUTH_FAILED,
    );
  }

  const googleId = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true;
  const name =
    (typeof payload.name === 'string' && payload.name.trim()) ||
    email.split('@')[0] ||
    'CareSync User';
  const picture =
    typeof payload.picture === 'string' && /^https?:\/\/.+/i.test(payload.picture.trim())
      ? payload.picture.trim()
      : null;

  if (!googleId || !email || !emailVerified) {
    throw new AppError(
      401,
      'Google account must have a verified email address to sign in.',
      ERROR_CODES.GOOGLE_AUTH_FAILED,
    );
  }

  return {
    googleId,
    email,
    name: name.slice(0, 100),
    profileImage: picture,
    emailVerified: true,
  };
}

let cachedClient: OAuth2Client | null = null;
let cachedClientId = '';

function getOAuthClient(clientId: string): OAuth2Client {
  if (!cachedClient || cachedClientId !== clientId) {
    cachedClient = new OAuth2Client(clientId);
    cachedClientId = clientId;
  }
  return cachedClient;
}

export async function verifyGoogleIdToken(
  credential: string,
  googleClientId: string,
): Promise<VerifiedGoogleIdentity> {
  const clientId = googleClientId.trim();

  if (!clientId) {
    throw new AppError(
      503,
      'Google authentication is currently unavailable on this server.',
      ERROR_CODES.SERVICE_UNAVAILABLE,
    );
  }

  try {
    const client = getOAuthClient(clientId);
    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience: clientId,
    });

    return mapVerifiedGooglePayload(ticket.getPayload(), clientId);
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    if (isNetworkOrProviderUnavailable(error)) {
      throw new AppError(
        503,
        'Google authentication service is temporarily unavailable.',
        ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }

    throw new AppError(
      401,
      'Google sign-in could not be completed. Please try again.',
      ERROR_CODES.GOOGLE_AUTH_FAILED,
    );
  }
}
