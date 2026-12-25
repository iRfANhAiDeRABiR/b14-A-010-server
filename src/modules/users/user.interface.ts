import type { Types } from 'mongoose';

import type {
  AccountStatus,
  AuthProviderType,
  DoctorApplicationStatus,
  UserRole,
  VerificationStatus,
} from '../../constants/app.constants.js';

export type StoredDoctorApplicationStatus = DoctorApplicationStatus | 'not-submitted';

export interface IUser {
  _id: Types.ObjectId;
  name: string;
  email: string;
  password?: string | null;
  profileImage: string | null;
  phone?: string | null;
  bio?: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
  suspensionReason?: string | null;
  authProvider: AuthProviderType;
  googleId?: string | null;
  isEmailVerified: boolean;
  professionalApplicationStatus: StoredDoctorApplicationStatus;
  isVerified: boolean;
  tokenVersion: number;
  lastLoginAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Explicit allowlist serialized user payload matching `client/src/features/auth/types/auth.types.ts` `AuthUser`.
 */
export interface SafeUserDto {
  id: string;
  name: string;
  email: string;
  profileImage: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
  verificationStatus?: VerificationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfileDto extends SafeUserDto {
  phone: string;
  bio: string;
}
