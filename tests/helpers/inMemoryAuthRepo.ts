import crypto from 'node:crypto';
import type { Express } from 'express';

import { createApp, type AppFactoryOptions } from '../../src/app.js';
import { createAuthenticateMiddleware } from '../../src/middlewares/authenticate.js';
import {
  createAuthService,
  type AuthUserRepository,
  type CreateStoredUserData,
  type StoredUserRecord,
} from '../../src/modules/auth/auth.service.js';
import type { VerifiedGoogleIdentity } from '../../src/utils/googleAuth.js';
import { serializeSafeUser } from '../../src/modules/users/user.serializer.js';

export const TEST_JWT_SECRET = 'caresync-isolated-test-signing-key-32chars-minimum';
export const TEST_GOOGLE_CLIENT_ID = '1234567890-test.apps.googleusercontent.com';

export type InMemoryRepoWithLookup = AuthUserRepository & {
  findById(userId: string): Promise<StoredUserRecord | null>;
};

export function createInMemoryAuthRepo() {
  const users = new Map<string, StoredUserRecord>();

  const repo: InMemoryRepoWithLookup = {
    async findById(userId) {
      const found = users.get(userId);
      return found ? { ...found } : null;
    },

    async findByEmail(email) {
      const target = email.trim().toLowerCase();
      for (const user of users.values()) {
        if (user.email === target) {
          return { ...user };
        }
      }
      return null;
    },

    async findByEmailWithPassword(email) {
      const target = email.trim().toLowerCase();
      for (const user of users.values()) {
        if (user.email === target) {
          return { ...user };
        }
      }
      return null;
    },

    async findByGoogleId(googleId) {
      for (const user of users.values()) {
        if (user.googleId === googleId) {
          return { ...user };
        }
      }
      return null;
    },

    async createUser(payload: CreateStoredUserData) {
      for (const existing of users.values()) {
        if (existing.email === payload.email) {
          const dupErr = new Error('E11000 duplicate key error email') as Error & { code?: number };
          dupErr.code = 11000;
          throw dupErr;
        }
        if (payload.googleId && existing.googleId === payload.googleId) {
          const dupErr = new Error('E11000 duplicate key error googleId') as Error & {
            code?: number;
          };
          dupErr.code = 11000;
          throw dupErr;
        }
      }

      const id = crypto.randomBytes(12).toString('hex');
      const now = new Date();
      const stored: StoredUserRecord = {
        _id: id,
        name: payload.name,
        email: payload.email,
        password: payload.password,
        profileImage: payload.profileImage,
        role: payload.role,
        accountStatus: payload.accountStatus,
        authProvider: payload.authProvider,
        googleId: payload.googleId,
        isEmailVerified: payload.isEmailVerified,
        professionalApplicationStatus: payload.professionalApplicationStatus,
        isVerified: payload.isVerified,
        tokenVersion: payload.tokenVersion,
        lastLoginAt: payload.lastLoginAt ?? null,
        createdAt: now,
        updatedAt: now,
      };

      users.set(id, stored);
      return { ...stored };
    },

    async recordLastLogin(userId, loggedInAt) {
      const found = users.get(userId);
      if (found) {
        found.lastLoginAt = loggedInAt;
        found.updatedAt = new Date();
      }
    },

    async incrementTokenVersion(userId) {
      const found = users.get(userId);
      if (found) {
        found.tokenVersion += 1;
        found.updatedAt = new Date();
      }
    },
  };

  return { repo, users };
}

export function createAuthTestApp(
  options: {
    repo?: InMemoryRepoWithLookup;
    verifyGoogleCredential?: (
      credential: string,
      googleClientId: string,
    ) => Promise<VerifiedGoogleIdentity>;
    googleClientId?: string;
    isProduction?: boolean;
    enableAuthRateLimiters?: boolean;
    enableCsrfProtection?: boolean;
    registerDiagnosticRoutes?: (
      app: Express,
      authenticateMiddleware: ReturnType<typeof createAuthenticateMiddleware>,
    ) => void;
  } = {},
) {
  const fallback = createInMemoryAuthRepo();
  const repo = options.repo ?? fallback.repo;
  const users = options.repo ? null : fallback.users;

  const authService = createAuthService({
    userRepository: repo,
    verifyGoogleCredential: options.verifyGoogleCredential,
    getJwtConfig: () => ({
      secret: TEST_JWT_SECRET,
      expiresIn: '7d',
      googleClientId: options.googleClientId ?? TEST_GOOGLE_CLIENT_ID,
    }),
  });

  const authenticateMiddleware = createAuthenticateMiddleware({
    findUserById: async (userId) => repo.findById(userId),
    getJwtSecret: () => TEST_JWT_SECRET,
    getCookieName: () => 'caresync_access',
  });

  const appOptions: AppFactoryOptions = {
    isProduction: options.isProduction ?? false,
    enableRateLimit: false,
    enableCsrfProtection: options.enableCsrfProtection ?? true,
    allowedOrigins: ['http://localhost:3000'],
    authRouterOptions: {
      authService,
      authenticateMiddleware,
      enableAuthRateLimiters: options.enableAuthRateLimiters ?? false,
      getCookieSettings: () => ({
        cookieName: 'caresync_access',
        isProduction: options.isProduction ?? false,
        sameSite: 'lax',
        maxAgeDays: 7,
      }),
    },
    registerDiagnosticRoutes: options.registerDiagnosticRoutes
      ? (app) => options.registerDiagnosticRoutes!(app, authenticateMiddleware)
      : undefined,
  };

  const app = createApp(appOptions);
  return { app, repo, users, authService, authenticateMiddleware, serializeSafeUser };
}
