import { getEnv } from '../../config/env.js';
import { ERROR_CODES } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import { validateAvatarUploadFile, type SupportedMimeType } from '../../utils/fileValidation.js';
import { uploadImageToImgBB, type ImgBBUploadResult } from '../../utils/imgbb.js';
import type { IUser, UserProfileDto } from '../users/user.interface.js';
import { User } from '../users/user.model.js';
import { serializeUserProfile } from '../users/user.serializer.js';
import type { UpdateProfileInput } from './profile.validation.js';

export type ProfileUserRecord = Pick<
  IUser,
  | 'name'
  | 'email'
  | 'phone'
  | 'bio'
  | 'profileImage'
  | 'role'
  | 'accountStatus'
  | 'professionalApplicationStatus'
  | 'isVerified'
> & {
  _id: { toString(): string } | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
};

export interface ProfileRepository {
  findProfileById(userId: string): Promise<ProfileUserRecord | null>;
  updateEditableFields(
    userId: string,
    payload: { name: string; phone: string | null; bio: string | null },
  ): Promise<ProfileUserRecord | null>;
  updateAvatarUrl(userId: string, profileImage: string): Promise<ProfileUserRecord | null>;
}

const mongooseProfileRepo: ProfileRepository = {
  async findProfileById(userId) {
    return User.findById(userId)
      .select(
        'name email phone bio profileImage role accountStatus professionalApplicationStatus isVerified createdAt updatedAt',
      )
      .lean<ProfileUserRecord | null>();
  },

  async updateEditableFields(userId, payload) {
    return User.findByIdAndUpdate(
      userId,
      {
        $set: {
          name: payload.name,
          phone: payload.phone,
          bio: payload.bio,
        },
      },
      { new: true, runValidators: true },
    )
      .select(
        'name email phone bio profileImage role accountStatus professionalApplicationStatus isVerified createdAt updatedAt',
      )
      .lean<ProfileUserRecord | null>();
  },

  async updateAvatarUrl(userId, profileImage) {
    return User.findByIdAndUpdate(
      userId,
      { $set: { profileImage } },
      { new: true, runValidators: true },
    )
      .select(
        'name email phone bio profileImage role accountStatus professionalApplicationStatus isVerified createdAt updatedAt',
      )
      .lean<ProfileUserRecord | null>();
  },
};

export interface ProfileServiceDependencies {
  repo?: ProfileRepository;
  uploadToImgBB?: (params: {
    buffer: Buffer;
    fileName: string;
    mimeType: SupportedMimeType;
    apiKey: string;
  }) => Promise<ImgBBUploadResult>;
  getImgBBApiKey?: () => string;
}

export function createProfileService(deps: ProfileServiceDependencies = {}) {
  const repo = deps.repo ?? mongooseProfileRepo;
  const uploadToImgBB = deps.uploadToImgBB ?? uploadImageToImgBB;
  const getImgBBApiKey = deps.getImgBBApiKey ?? (() => getEnv().imgbbApiKey);

  return {
    async getMyProfile(userId: string): Promise<UserProfileDto> {
      const user = await repo.findProfileById(userId);
      if (!user) {
        throw AppError.notFound('User profile not found.', ERROR_CODES.USER_NOT_FOUND);
      }
      return serializeUserProfile(user);
    },

    async updateMyProfile(userId: string, input: UpdateProfileInput): Promise<UserProfileDto> {
      const updated = await repo.updateEditableFields(userId, {
        name: input.name.trim(),
        phone: input.phone.trim() || null,
        bio: input.bio.trim() || null,
      });

      if (!updated) {
        throw AppError.notFound('User profile not found.', ERROR_CODES.USER_NOT_FOUND);
      }

      return serializeUserProfile(updated);
    },

    async uploadMyAvatar(
      userId: string,
      file: Express.Multer.File | undefined,
    ): Promise<{ profileImage: string; user: UserProfileDto }> {
      const validatedFile = validateAvatarUploadFile(file);

      const uploadResult = await uploadToImgBB({
        buffer: validatedFile.buffer,
        fileName: validatedFile.fileName,
        mimeType: validatedFile.mimeType,
        apiKey: getImgBBApiKey(),
      });

      const updated = await repo.updateAvatarUrl(userId, uploadResult.url);
      if (!updated) {
        throw AppError.notFound('User profile not found.', ERROR_CODES.USER_NOT_FOUND);
      }

      return {
        profileImage: uploadResult.url,
        user: serializeUserProfile(updated),
      };
    },
  };
}

export const profileService = createProfileService();
