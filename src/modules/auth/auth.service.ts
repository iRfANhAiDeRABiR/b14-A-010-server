import { getEnv } from '../../config/env.js';
import { ERROR_CODES } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import { verifyGoogleIdToken, type VerifiedGoogleIdentity } from '../../utils/googleAuth.js';
import { generateAccessToken, verifyAccessToken } from '../../utils/jwt.js';
import { comparePassword, hashPassword } from '../../utils/password.js';
import {
  ACCOUNT_STATUS,
  DOCTOR_APPLICATION_STATUS,
  PUBLIC_REGISTRATION_ROLES,
  USER_ROLE,
} from '../users/user.constants.js';
import type { IUser, StoredDoctorApplicationStatus } from '../users/user.interface.js';
import { User } from '../users/user.model.js';
import { serializeSafeUser } from '../users/user.serializer.js';
import type {
  AuthSessionResult,
  GoogleLoginInput,
  LoginInput,
  RegisterInput,
} from './auth.interface.js';

export type StoredUserRecord = Pick<
  IUser,
  | 'name'
  | 'email'
  | 'password'
  | 'profileImage'
  | 'role'
  | 'accountStatus'
  | 'authProvider'
  | 'googleId'
  | 'isEmailVerified'
  | 'professionalApplicationStatus'
  | 'isVerified'
  | 'tokenVersion'
  | 'lastLoginAt'
> & {
  _id: { toString(): string } | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
};

export interface CreateStoredUserData {
  name: string;
  email: string;
  password: string | null;
  profileImage: string | null;
  role: IUser['role'];
  accountStatus: IUser['accountStatus'];
  authProvider: IUser['authProvider'];
  googleId: string | null;
  isEmailVerified: boolean;
  professionalApplicationStatus: StoredDoctorApplicationStatus;
  isVerified: boolean;
  tokenVersion: number;
  lastLoginAt?: Date | null;
}

export interface AuthUserRepository {
  findByEmail(email: string): Promise<StoredUserRecord | null>;
  findByEmailWithPassword(email: string): Promise<StoredUserRecord | null>;
  findByGoogleId(googleId: string): Promise<StoredUserRecord | null>;
  createUser(payload: CreateStoredUserData): Promise<StoredUserRecord>;
  recordLastLogin(userId: string, loggedInAt: Date): Promise<void>;
  incrementTokenVersion(userId: string): Promise<void>;
}

const mongooseAuthRepository: AuthUserRepository = {
  async findByEmail(email: string) {
    return User.findOne({ email }).lean<StoredUserRecord | null>();
  },

  async findByEmailWithPassword(email: string) {
    return User.findOne({ email }).select('+password').lean<StoredUserRecord | null>();
  },

  async findByGoogleId(googleId: string) {
    return User.findOne({ googleId }).lean<StoredUserRecord | null>();
  },

  async createUser(payload: CreateStoredUserData) {
    const created = await User.create(payload);
    return created.toObject() as StoredUserRecord;
  },

  async recordLastLogin(userId: string, loggedInAt: Date) {
    await User.updateOne({ _id: userId }, { $set: { lastLoginAt: loggedInAt } });
  },

  async incrementTokenVersion(userId: string) {
    await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
  },
};

export interface AuthServiceDependencies {
  userRepository?: AuthUserRepository;
  verifyGoogleCredential?: (
    credential: string,
    googleClientId: string,
  ) => Promise<VerifiedGoogleIdentity>;
  getJwtConfig?: () => { secret: string; expiresIn: string; googleClientId: string };
}

function isMongoDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
}

function extractUserId(user: StoredUserRecord): string {
  return typeof user._id === 'string' ? user._id : user._id.toString();
}

export function createAuthService(deps: AuthServiceDependencies = {}) {
  const repo = deps.userRepository ?? mongooseAuthRepository;
  const verifyGoogle = deps.verifyGoogleCredential ?? verifyGoogleIdToken;
  const getJwtConfig =
    deps.getJwtConfig ??
    (() => {
      const env = getEnv();
      return {
        secret: env.jwtSecret,
        expiresIn: env.jwtExpiresIn,
        googleClientId: env.googleClientId,
      };
    });

  function issueSessionForUser(user: StoredUserRecord): AuthSessionResult {
    const { secret, expiresIn } = getJwtConfig();
    const userId = extractUserId(user);
    const accessToken = generateAccessToken(
      {
        sub: userId,
        role: user.role,
        tokenVersion: user.tokenVersion ?? 0,
      },
      { secret, expiresIn },
    );

    return {
      user: serializeSafeUser(user),
      accessToken,
    };
  }

  return {
    async registerUser(input: RegisterInput): Promise<AuthSessionResult> {
      const normalizedEmail = input.email.trim().toLowerCase();

      if (!PUBLIC_REGISTRATION_ROLES.includes(input.role)) {
        throw AppError.forbidden('Selected role cannot be created via public registration.');
      }

      const existing = await repo.findByEmail(normalizedEmail);
      if (existing) {
        throw AppError.conflict(
          'An account with this email already exists.',
          ERROR_CODES.EMAIL_ALREADY_EXISTS,
        );
      }

      const passwordHash = await hashPassword(input.password);

      const newUserPayload: CreateStoredUserData = {
        name: input.name.trim(),
        email: normalizedEmail,
        password: passwordHash,
        profileImage: input.profileImage.trim(),
        role: input.role,
        accountStatus: ACCOUNT_STATUS.ACTIVE,
        authProvider: 'local',
        googleId: null,
        isEmailVerified: false,
        professionalApplicationStatus:
          input.role === USER_ROLE.OPERATOR
            ? DOCTOR_APPLICATION_STATUS.PENDING
            : DOCTOR_APPLICATION_STATUS.NOT_SUBMITTED,
        isVerified: false,
        tokenVersion: 0,
        lastLoginAt: new Date(),
      };

      let created: StoredUserRecord;
      try {
        created = await repo.createUser(newUserPayload);
      } catch (error) {
        if (isMongoDuplicateKeyError(error)) {
          throw AppError.conflict(
            'An account with this email already exists.',
            ERROR_CODES.EMAIL_ALREADY_EXISTS,
          );
        }
        throw error;
      }

      return issueSessionForUser(created);
    },

    async loginUser(input: LoginInput): Promise<AuthSessionResult> {
      const normalizedEmail = input.email.trim().toLowerCase();
      const user = await repo.findByEmailWithPassword(normalizedEmail);

      if (!user || !user.password) {
        throw new AppError(401, 'Invalid email or password.', ERROR_CODES.INVALID_CREDENTIALS);
      }

      const isPasswordValid = await comparePassword(input.password, user.password);
      if (!isPasswordValid) {
        throw new AppError(401, 'Invalid email or password.', ERROR_CODES.INVALID_CREDENTIALS);
      }

      if (user.accountStatus === ACCOUNT_STATUS.SUSPENDED) {
        throw new AppError(
          403,
          'Your account has been suspended. Please contact support.',
          ERROR_CODES.ACCOUNT_SUSPENDED,
        );
      }

      const userId = extractUserId(user);
      const loginTime = new Date();
      await repo.recordLastLogin(userId, loginTime);

      return issueSessionForUser({
        ...user,
        lastLoginAt: loginTime,
      });
    },

    async googleSignIn(input: GoogleLoginInput): Promise<AuthSessionResult> {
      const { googleClientId } = getJwtConfig();
      const identity = await verifyGoogle(input.credential, googleClientId);

      // 1. Existing Google-linked account preserves its database role & status
      const existingGoogleUser = await repo.findByGoogleId(identity.googleId);
      if (existingGoogleUser) {
        if (existingGoogleUser.accountStatus === ACCOUNT_STATUS.SUSPENDED) {
          throw new AppError(
            403,
            'Your account has been suspended. Please contact support.',
            ERROR_CODES.ACCOUNT_SUSPENDED,
          );
        }

        const loginTime = new Date();
        await repo.recordLastLogin(extractUserId(existingGoogleUser), loginTime);

        return issueSessionForUser({
          ...existingGoogleUser,
          lastLoginAt: loginTime,
        });
      }

      // 2. Guard against insecure silent linking onto an existing local password account
      const existingEmailUser = await repo.findByEmail(identity.email);
      if (existingEmailUser) {
        throw AppError.conflict(
          'An account with this email already exists using email and password sign-in.',
          ERROR_CODES.EMAIL_ALREADY_EXISTS,
        );
      }

      // 3. Create new verified-email Google account (patient by default, never admin or approved doctor)
      const assignedRole =
        input.role && PUBLIC_REGISTRATION_ROLES.includes(input.role)
          ? input.role
          : USER_ROLE.PATIENT;

      const googleUserPayload: CreateStoredUserData = {
        name: identity.name,
        email: identity.email,
        password: null,
        profileImage: identity.profileImage,
        role: assignedRole,
        accountStatus: ACCOUNT_STATUS.ACTIVE,
        authProvider: 'google',
        googleId: identity.googleId,
        isEmailVerified: identity.emailVerified,
        professionalApplicationStatus:
          assignedRole === USER_ROLE.OPERATOR
            ? DOCTOR_APPLICATION_STATUS.PENDING
            : DOCTOR_APPLICATION_STATUS.NOT_SUBMITTED,
        isVerified: false,
        tokenVersion: 0,
        lastLoginAt: new Date(),
      };

      let created: StoredUserRecord;
      try {
        created = await repo.createUser(googleUserPayload);
      } catch (error) {
        if (isMongoDuplicateKeyError(error)) {
          throw AppError.conflict(
            'An account with this email or Google identity already exists.',
            ERROR_CODES.EMAIL_ALREADY_EXISTS,
          );
        }
        throw error;
      }

      return issueSessionForUser(created);
    },

    async logoutUser(rawToken?: string): Promise<void> {
      if (!rawToken || !rawToken.trim()) {
        return;
      }

      try {
        const { secret } = getJwtConfig();
        const decoded = verifyAccessToken(rawToken, secret);
        await repo.incrementTokenVersion(decoded.sub);
      } catch {
        // Expired or invalid cookies still clear cleanly so users never enter a logout loop
      }
    },

    async invalidateUserSessions(userId: string): Promise<void> {
      await repo.incrementTokenVersion(userId);
    },
  };
}

export const authService = createAuthService();
