import type { CookieOptions, Response } from 'express';

import { AUTH_DEFAULTS } from '../constants/app.constants.js';
import type { CookieSameSitePolicy } from '../config/env.js';

export interface AuthCookieSettings {
  cookieName?: string;
  isProduction?: boolean;
  sameSite?: CookieSameSitePolicy;
  maxAgeDays?: number;
}

export function getAuthCookieOptions(settings: AuthCookieSettings = {}): CookieOptions {
  const isProduction = settings.isProduction ?? process.env.NODE_ENV === 'production';
  const sameSite: CookieSameSitePolicy = settings.sameSite ?? 'lax';
  const maxAgeDays = settings.maxAgeDays ?? AUTH_DEFAULTS.DEFAULT_COOKIE_MAX_AGE_DAYS;
  const secure = sameSite === 'none' ? true : isProduction;

  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
    maxAge: maxAgeDays * 24 * 60 * 60 * 1000,
  };
}

export function resolveAuthCookieName(settings: AuthCookieSettings = {}): string {
  return settings.cookieName || process.env.AUTH_COOKIE_NAME || AUTH_DEFAULTS.DEFAULT_COOKIE_NAME;
}

export function setAuthCookie(
  res: Response,
  token: string,
  settings: AuthCookieSettings = {},
): void {
  const cookieName = resolveAuthCookieName(settings);
  res.cookie(cookieName, token, getAuthCookieOptions(settings));
}

export function clearAuthCookie(res: Response, settings: AuthCookieSettings = {}): void {
  const cookieName = resolveAuthCookieName(settings);
  const { maxAge: _maxAge, ...clearOptions } = getAuthCookieOptions(settings);
  res.clearCookie(cookieName, clearOptions);
}
