import type { Request, Response } from 'express';

import { getEnv } from '../../config/env.js';
import { getValidatedData } from '../../middlewares/validateRequest.js';
import {
  clearAuthCookie,
  resolveAuthCookieName,
  setAuthCookie,
  type AuthCookieSettings,
} from '../../utils/authCookie.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import type { SafeUserDto } from '../users/user.interface.js';
import type {
  AuthSessionResult,
  GoogleLoginInput,
  LoginInput,
  RegisterInput,
} from './auth.interface.js';
import { authService as defaultAuthService } from './auth.service.js';

export interface AuthControllerService {
  registerUser(input: RegisterInput): Promise<AuthSessionResult>;
  loginUser(input: LoginInput): Promise<AuthSessionResult>;
  googleSignIn(input: GoogleLoginInput): Promise<AuthSessionResult>;
  logoutUser(rawToken?: string): Promise<void>;
}

export interface AuthControllerDependencies {
  authService?: AuthControllerService;
  getCookieSettings?: () => AuthCookieSettings;
}

function defaultGetCookieSettings(): AuthCookieSettings {
  const env = getEnv();
  return {
    cookieName: env.authCookieName,
    isProduction: env.isProduction,
    sameSite: env.authCookieSameSite,
    maxAgeDays: env.authCookieMaxAgeDays,
  };
}

function preventAuthCaching(res: Response): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
}

export function createAuthController(deps: AuthControllerDependencies = {}) {
  const service = deps.authService ?? defaultAuthService;
  const getCookieSettings = deps.getCookieSettings ?? defaultGetCookieSettings;

  return {
    register: catchAsync(async (req: Request, res: Response) => {
      preventAuthCaching(res);
      const validated = getValidatedData<RegisterInput>(res);
      const body = validated.body ?? (req.body as RegisterInput);

      const session = await service.registerUser(body);
      setAuthCookie(res, session.accessToken, getCookieSettings());

      sendResponse(res, {
        statusCode: 201,
        message: 'Account created successfully.',
        data: { user: session.user },
      });
    }),

    login: catchAsync(async (req: Request, res: Response) => {
      preventAuthCaching(res);
      const validated = getValidatedData<LoginInput>(res);
      const body = validated.body ?? (req.body as LoginInput);

      const session = await service.loginUser(body);
      setAuthCookie(res, session.accessToken, getCookieSettings());

      sendResponse(res, {
        statusCode: 200,
        message: 'Login successful.',
        data: { user: session.user },
      });
    }),

    googleLogin: catchAsync(async (req: Request, res: Response) => {
      preventAuthCaching(res);
      const validated = getValidatedData<GoogleLoginInput>(res);
      const body = validated.body ?? (req.body as GoogleLoginInput);

      const session = await service.googleSignIn(body);
      setAuthCookie(res, session.accessToken, getCookieSettings());

      sendResponse(res, {
        statusCode: 200,
        message: 'Google authentication successful.',
        data: { user: session.user },
      });
    }),

    getCurrentUser: catchAsync(async (_req: Request, res: Response) => {
      preventAuthCaching(res);
      const safeUser = res.locals.authenticatedUserDoc as SafeUserDto;

      sendResponse(res, {
        statusCode: 200,
        message: 'Authenticated user retrieved successfully.',
        data: { user: safeUser },
      });
    }),

    logout: catchAsync(async (req: Request, res: Response) => {
      preventAuthCaching(res);
      const cookieSettings = getCookieSettings();
      const cookieName = resolveAuthCookieName(cookieSettings);
      const rawToken =
        req.cookies && typeof req.cookies[cookieName] === 'string'
          ? (req.cookies[cookieName] as string)
          : undefined;

      await service.logoutUser(rawToken);
      clearAuthCookie(res, cookieSettings);

      sendResponse(res, {
        statusCode: 200,
        message: 'Signed out successfully.',
        data: null,
      });
    }),
  };
}

export const authController = createAuthController();
