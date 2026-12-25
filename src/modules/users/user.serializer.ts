import type { VerificationStatus } from '../../constants/app.constants.js';
import { ACCOUNT_STATUS, DOCTOR_APPLICATION_STATUS, USER_ROLE } from './user.constants.js';
import type { IUser, SafeUserDto, UserProfileDto } from './user.interface.js';

function resolveOperatorVerificationStatus(user: {
  role: IUser['role'];
  accountStatus: IUser['accountStatus'];
  professionalApplicationStatus?: IUser['professionalApplicationStatus'];
  isVerified?: boolean;
}): VerificationStatus | undefined {
  if (user.role !== USER_ROLE.OPERATOR) {
    return undefined;
  }

  if (user.accountStatus === ACCOUNT_STATUS.SUSPENDED) {
    return 'Suspended';
  }

  if (user.isVerified) {
    return 'Verified';
  }

  switch (user.professionalApplicationStatus) {
    case DOCTOR_APPLICATION_STATUS.APPROVED:
      return 'Approved';
    case DOCTOR_APPLICATION_STATUS.REJECTED:
      return 'Rejected';
    case DOCTOR_APPLICATION_STATUS.PENDING:
    case DOCTOR_APPLICATION_STATUS.NOT_SUBMITTED:
    default:
      return 'Pending';
  }
}

type SerializableUserInput = Pick<
  IUser,
  | 'name'
  | 'email'
  | 'profileImage'
  | 'role'
  | 'accountStatus'
  | 'professionalApplicationStatus'
  | 'isVerified'
> & {
  _id?: { toString(): string } | string;
  id?: string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
};

/**
 * Projects only allowlisted safe properties for client consumption.
 * Explicitly omits password hashes, googleId, tokenVersion, and internal secrets.
 */
export function serializeSafeUser(user: SerializableUserInput): SafeUserDto {
  const rawId =
    typeof user.id === 'string' && user.id.length > 0
      ? user.id
      : user._id
        ? user._id.toString()
        : '';

  const verificationStatus = resolveOperatorVerificationStatus(user);
  const createdAt =
    user.createdAt instanceof Date
      ? user.createdAt.toISOString()
      : (user.createdAt ?? new Date().toISOString());
  const updatedAt =
    user.updatedAt instanceof Date ? user.updatedAt.toISOString() : (user.updatedAt ?? createdAt);

  return {
    id: rawId,
    name: user.name,
    email: user.email,
    profileImage: user.profileImage && user.profileImage.trim() !== '' ? user.profileImage : null,
    role: user.role,
    accountStatus: user.accountStatus,
    ...(verificationStatus ? { verificationStatus } : {}),
    createdAt,
    updatedAt,
  };
}

type SerializableProfileInput = SerializableUserInput & {
  phone?: string | null;
  bio?: string | null;
};

export function serializeUserProfile(user: SerializableProfileInput): UserProfileDto {
  const base = serializeSafeUser(user);
  return {
    ...base,
    phone: typeof user.phone === 'string' ? user.phone : '',
    bio: typeof user.bio === 'string' ? user.bio : '',
  };
}
