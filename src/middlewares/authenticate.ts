import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { getEnv } from '../config/env.js';
import { ERROR_CODES } from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';
import type { IUser } from '../modules/users/user.interface.js';
import { User } from '../modules/users/user.model.js';
import { serializeSafeUser } from '../modules/users/user.serializer.js';
import { ACCOUNT_STATUS } from '../modules/users/user.constants.js';
import { resolveAuthCookieName } from '../utils/authCookie.js';
import { verifyAccessToken } from '../utils/jwt.js';

export type AuthUserLookupRecord = Pick<
  IUser,
  | 'name'
  | 'email'
  | 'profileImage'
  | 'role'
  | 'accountStatus'
  | 'professionalApplicationStatus'
  | 'isVerified'
  | 'tokenVersion'
> & {
  _id: { toString(): string } | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
};

export interface AuthenticateDependencies {
  findUserById?: (userId: string) => Promise<AuthUserLookupRecord | null>;
  getJwtSecret?: () => string;
  getCookieName?: () => string;
}

async function defaultFindUserById(userId: string): Promise<AuthUserLookupRecord | null> {
  return User.findById(userId)
    .select(
      'name email profileImage role accountStatus professionalApplicationStatus isVerified tokenVersion createdAt updatedAt',
    )
    .lean<AuthUserLookupRecord | null>();
}

export function createAuthenticateMiddleware(deps: AuthenticateDependencies = {}): RequestHandler {
  const findUserById = deps.findUserById ?? defaultFindUserById;
  const getJwtSecret = deps.getJwtSecret ?? (() => getEnv().jwtSecret);
  const getCookieName =
    deps.getCookieName ?? (() => resolveAuthCookieName({ cookieName: getEnv().authCookieName }));

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const cookieName = getCookieName();
      const rawToken =
        req.cookies && typeof req.cookies[cookieName] === 'string'
          ? (req.cookies[cookieName] as string).trim()
          : '';

      if (!rawToken) {
        throw new AppError(401, 'Authentication required.', ERROR_CODES.SESSION_EXPIRED);
      }

      const payload = verifyAccessToken(rawToken, getJwtSecret());
      const userDoc = await findUserById(payload.sub);

      if (!userDoc) {
        throw new AppError(
          401,
          'Your session has expired. Please sign in again.',
          ERROR_CODES.SESSION_EXPIRED,
        );
      }

      if (userDoc.tokenVersion !== payload.tokenVersion) {
        throw new AppError(
          401,
          'Your session has expired. Please sign in again.',
          ERROR_CODES.SESSION_EXPIRED,
        );
      }

      if (userDoc.accountStatus === ACCOUNT_STATUS.SUSPENDED) {
        throw new AppError(
          403,
          'Your account has been suspended. Please contact support.',
          ERROR_CODES.ACCOUNT_SUSPENDED,
        );
      }

      const userId = typeof userDoc._id === 'string' ? userDoc._id : userDoc._id.toString();

      req.user = {
        id: userId,
        role: userDoc.role,
        accountStatus: userDoc.accountStatus,
        professionalApplicationStatus: userDoc.professionalApplicationStatus,
        isVerified: Boolean(userDoc.isVerified),
        tokenVersion: userDoc.tokenVersion,
      };

      res.locals.authenticatedUserDoc = serializeSafeUser(userDoc);
      next();
    } catch (error) {
      next(error);
    }
  };
}

export const authenticate = createAuthenticateMiddleware();
