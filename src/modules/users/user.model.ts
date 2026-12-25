import mongoose, { Schema, type Model } from 'mongoose';

import { ACCOUNT_STATUSES, AUTH_PROVIDERS, USER_ROLES } from '../../constants/app.constants.js';
import {
  ACCOUNT_STATUS,
  DOCTOR_APPLICATION_STATUS,
  USER_COLLECTION,
  USER_ROLE,
} from './user.constants.js';
import type { IUser } from './user.interface.js';

const USER_IMAGE_URL_REGEX = /^(https?:\/\/.+|\/images\/[a-zA-Z0-9._/-]+)$/i;
const PHONE_FORMAT_REGEX = /^[+\d\s()-]{6,22}$/;

const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: [true, 'Full name is required.'],
      trim: true,
      minlength: [2, 'Full name must be at least 2 characters.'],
      maxlength: [100, 'Full name must not exceed 100 characters.'],
    },
    email: {
      type: String,
      required: [true, 'Email address is required.'],
      trim: true,
      lowercase: true,
      unique: true,
      maxlength: [254, 'Email address must not exceed 254 characters.'],
    },
    password: {
      type: String,
      default: null,
      select: false,
    },
    profileImage: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator: (value: string | null) =>
          value === null || value === '' || USER_IMAGE_URL_REGEX.test(value),
        message: 'Profile image must be a valid HTTP or HTTPS URL.',
      },
    },
    phone: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator: (value: string | null) =>
          value === null || value === '' || PHONE_FORMAT_REGEX.test(value),
        message: 'Phone number contains invalid characters.',
      },
    },
    bio: {
      type: String,
      trim: true,
      default: null,
      maxlength: [800, 'Bio must not exceed 800 characters.'],
    },
    role: {
      type: String,
      enum: USER_ROLES,
      default: USER_ROLE.PATIENT,
      required: true,
    },
    accountStatus: {
      type: String,
      enum: ACCOUNT_STATUSES,
      default: ACCOUNT_STATUS.ACTIVE,
      required: true,
    },
    suspensionReason: {
      type: String,
      trim: true,
      default: null,
      maxlength: [1000, 'Suspension reason must not exceed 1000 characters.'],
    },
    authProvider: {
      type: String,
      enum: AUTH_PROVIDERS,
      default: 'local',
      required: true,
    },
    googleId: {
      type: String,
      default: null,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    professionalApplicationStatus: {
      type: String,
      enum: [
        DOCTOR_APPLICATION_STATUS.NOT_SUBMITTED,
        DOCTOR_APPLICATION_STATUS.PENDING,
        DOCTOR_APPLICATION_STATUS.APPROVED,
        DOCTOR_APPLICATION_STATUS.REJECTED,
      ],
      default: DOCTOR_APPLICATION_STATUS.NOT_SUBMITTED,
      required: true,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    tokenVersion: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: USER_COLLECTION,
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        const sanitized = ret as {
          password?: unknown;
          googleId?: unknown;
          tokenVersion?: unknown;
        };
        delete sanitized.password;
        delete sanitized.googleId;
        delete sanitized.tokenVersion;
        return sanitized;
      },
    },
    toObject: {
      transform(_doc, ret) {
        const sanitized = ret as {
          password?: unknown;
          googleId?: unknown;
          tokenVersion?: unknown;
        };
        delete sanitized.password;
        delete sanitized.googleId;
        delete sanitized.tokenVersion;
        return sanitized;
      },
    },
  },
);

// Partial unique index guarantees multiple local users without googleId never collide
userSchema.index(
  { googleId: 1 },
  {
    unique: true,
    partialFilterExpression: { googleId: { $type: 'string' } },
  },
);

// Admin directory filtering & registration sorting index
userSchema.index({ role: 1, accountStatus: 1, createdAt: -1 });

export const User: Model<IUser> =
  (mongoose.models.User as Model<IUser> | undefined) ?? mongoose.model<IUser>('User', userSchema);
