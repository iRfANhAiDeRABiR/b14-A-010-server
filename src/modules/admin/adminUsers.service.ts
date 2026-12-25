import { Types } from 'mongoose';

import { ERROR_CODES, type AccountStatus, type UserRole } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import type { PaginationMeta } from '../../types/pagination.types.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { DoctorProfile } from '../operator/operator.model.js';
import type { StoredDoctorProfileRecord } from '../operator/operator.service.js';
import { ACCOUNT_STATUS, USER_ROLE } from '../users/user.constants.js';
import { User } from '../users/user.model.js';
import type { AdminUserDetailsDto, AdminUserDto, AdminUserSummary } from './admin.interface.js';
import type {
  AdminUsersQueryInput,
  ChangeUserRoleInput,
  UpdateUserStatusInput,
} from './admin.validation.js';

export interface StoredAdminUserRecord {
  _id: { toString(): string } | string;
  name: string;
  email: string;
  profileImage: string | null;
  phone?: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
  suspensionReason?: string | null;
  tokenVersion: number;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface AdminUsersRepository {
  findUsersPaginated(params: {
    page: number;
    limit: number;
    sort: AdminUsersQueryInput['sort'];
    search?: string;
    role?: UserRole;
    status?: AccountStatus;
  }): Promise<{ items: StoredAdminUserRecord[]; total: number }>;
  getUserSummaryCounts(): Promise<AdminUserSummary>;
  findUserById(userId: string): Promise<StoredAdminUserRecord | null>;
  findDoctorProfileByUserId(userId: string): Promise<StoredDoctorProfileRecord | null>;
  countActiveAdmins(excludeUserId?: string): Promise<number>;
  updateUserRole(userId: string, role: UserRole): Promise<StoredAdminUserRecord | null>;
  updateUserAccountStatus(
    userId: string,
    status: AccountStatus,
    suspensionReason: string | null,
  ): Promise<StoredAdminUserRecord | null>;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toIso(value?: Date | string | null): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string' && value.length > 0) return value;
  return new Date().toISOString();
}

const mongooseAdminUsersRepo: AdminUsersRepository = {
  async findUsersPaginated({ page, limit, sort, search, role, status }) {
    const filter: Record<string, unknown> = {};

    if (role) {
      filter.role = role;
    }
    if (status) {
      filter.accountStatus = status;
    }
    if (search?.trim()) {
      const regex = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ name: regex }, { email: regex }];
    }

    const sortSpec: Record<string, 1 | -1> =
      sort === 'oldest'
        ? { createdAt: 1 }
        : sort === 'name_asc'
          ? { name: 1, createdAt: -1 }
          : sort === 'name_desc'
            ? { name: -1, createdAt: -1 }
            : { createdAt: -1 };

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      User.find(filter)
        .select(
          'name email profileImage phone role accountStatus suspensionReason tokenVersion createdAt updatedAt',
        )
        .sort(sortSpec)
        .skip(skip)
        .limit(limit)
        .lean<StoredAdminUserRecord[]>(),
      User.countDocuments(filter),
    ]);

    return { items, total };
  },

  async getUserSummaryCounts() {
    const [totalUsers, patientCount, operatorCount, adminCount, suspendedCount] = await Promise.all(
      [
        User.countDocuments({}),
        User.countDocuments({ role: USER_ROLE.PATIENT }),
        User.countDocuments({ role: USER_ROLE.OPERATOR }),
        User.countDocuments({ role: USER_ROLE.ADMIN }),
        User.countDocuments({ accountStatus: ACCOUNT_STATUS.SUSPENDED }),
      ],
    );

    return {
      totalUsers,
      patientCount,
      operatorCount,
      adminCount,
      suspendedCount,
    };
  },

  async findUserById(userId) {
    if (!Types.ObjectId.isValid(userId)) {
      return null;
    }
    return User.findById(userId)
      .select(
        'name email profileImage phone role accountStatus suspensionReason tokenVersion createdAt updatedAt',
      )
      .lean<StoredAdminUserRecord | null>();
  },

  async findDoctorProfileByUserId(userId) {
    if (!Types.ObjectId.isValid(userId)) {
      return null;
    }
    return DoctorProfile.findOne({ userId }).lean<StoredDoctorProfileRecord | null>();
  },

  async countActiveAdmins(excludeUserId) {
    const filter: Record<string, unknown> = {
      role: USER_ROLE.ADMIN,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
    };
    if (excludeUserId && Types.ObjectId.isValid(excludeUserId)) {
      filter._id = { $ne: new Types.ObjectId(excludeUserId) };
    }
    return User.countDocuments(filter);
  },

  async updateUserRole(userId, role) {
    if (!Types.ObjectId.isValid(userId)) {
      return null;
    }
    return User.findByIdAndUpdate(
      userId,
      {
        $set: { role },
        $inc: { tokenVersion: 1 },
      },
      { new: true, runValidators: true },
    )
      .select(
        'name email profileImage phone role accountStatus suspensionReason tokenVersion createdAt updatedAt',
      )
      .lean<StoredAdminUserRecord | null>();
  },

  async updateUserAccountStatus(userId, status, suspensionReason) {
    if (!Types.ObjectId.isValid(userId)) {
      return null;
    }
    return User.findByIdAndUpdate(
      userId,
      {
        $set: {
          accountStatus: status,
          suspensionReason,
        },
        $inc: { tokenVersion: 1 },
      },
      { new: true, runValidators: true },
    )
      .select(
        'name email profileImage phone role accountStatus suspensionReason tokenVersion createdAt updatedAt',
      )
      .lean<StoredAdminUserRecord | null>();
  },
};

function serializeAdminUser(user: StoredAdminUserRecord): AdminUserDto {
  return {
    id: typeof user._id === 'string' ? user._id : user._id.toString(),
    name: user.name,
    email: user.email,
    profileImage: user.profileImage && user.profileImage.trim() !== '' ? user.profileImage : null,
    role: user.role,
    accountStatus: user.accountStatus,
    createdAt: toIso(user.createdAt),
    updatedAt: toIso(user.updatedAt ?? user.createdAt),
  };
}

function serializeAdminUserDetails(
  user: StoredAdminUserRecord,
  doctorProfile: StoredDoctorProfileRecord | null,
): AdminUserDetailsDto {
  return {
    ...serializeAdminUser(user),
    phone: user.phone && user.phone.trim() !== '' ? user.phone : null,
    suspensionReason:
      user.accountStatus === ACCOUNT_STATUS.SUSPENDED && user.suspensionReason
        ? user.suspensionReason
        : null,
    professionalProfile: doctorProfile
      ? {
          doctorApplicationId:
            typeof doctorProfile._id === 'string'
              ? doctorProfile._id
              : doctorProfile._id.toString(),
          professionalTitle: doctorProfile.professionalTitle ?? null,
          departmentName: doctorProfile.departmentName ?? doctorProfile.departmentId ?? null,
          clinicName: doctorProfile.clinicName ?? null,
          applicationStatus: doctorProfile.applicationStatus,
          isVerified: Boolean(doctorProfile.isVerified),
        }
      : null,
  };
}

export interface AdminUsersServiceDependencies {
  repo?: AdminUsersRepository;
}

export function createAdminUsersService(deps: AdminUsersServiceDependencies = {}) {
  const repo = deps.repo ?? mongooseAdminUsersRepo;

  return {
    async listUsers(query: AdminUsersQueryInput): Promise<{
      data: AdminUserDto[];
      meta: PaginationMeta;
      summary: AdminUserSummary;
    }> {
      const [{ items, total }, summary] = await Promise.all([
        repo.findUsersPaginated({
          page: query.page,
          limit: query.limit,
          sort: query.sort,
          search: query.search,
          role: query.role,
          status: query.status,
        }),
        repo.getUserSummaryCounts(),
      ]);

      return {
        data: items.map(serializeAdminUser),
        meta: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
        summary,
      };
    },

    async getUserDetails(userId: string): Promise<AdminUserDetailsDto> {
      const user = await repo.findUserById(userId);
      if (!user) {
        throw AppError.notFound('User account not found.', ERROR_CODES.NOT_FOUND);
      }

      const doctorProfile = await repo.findDoctorProfileByUserId(
        typeof user._id === 'string' ? user._id : user._id.toString(),
      );

      return serializeAdminUserDetails(user, doctorProfile);
    },

    async changeUserRole(
      actorAdminId: string,
      targetUserId: string,
      input: ChangeUserRoleInput,
    ): Promise<AdminUserDetailsDto> {
      const targetUser = await repo.findUserById(targetUserId);
      if (!targetUser) {
        throw AppError.notFound('User account not found.', ERROR_CODES.NOT_FOUND);
      }

      const resolvedTargetId =
        typeof targetUser._id === 'string' ? targetUser._id : targetUser._id.toString();

      if (actorAdminId === resolvedTargetId && input.role !== USER_ROLE.ADMIN) {
        throw new AppError(
          403,
          'Administrators cannot demote their own account.',
          ERROR_CODES.SELF_MODERATION_FORBIDDEN,
        );
      }

      if (targetUser.role === USER_ROLE.ADMIN && input.role !== USER_ROLE.ADMIN) {
        const remainingActiveAdmins = await repo.countActiveAdmins(resolvedTargetId);
        if (remainingActiveAdmins <= 0) {
          throw AppError.conflict(
            'Cannot demote the last active administrator account.',
            ERROR_CODES.LAST_ADMIN_PROTECTED,
          );
        }
      }

      const updated =
        targetUser.role === input.role
          ? targetUser
          : await repo.updateUserRole(resolvedTargetId, input.role);

      if (!updated) {
        throw AppError.notFound('User account not found.', ERROR_CODES.NOT_FOUND);
      }

      const doctorProfile = await repo.findDoctorProfileByUserId(resolvedTargetId);
      return serializeAdminUserDetails(updated, doctorProfile);
    },

    async updateUserStatus(
      actorAdminId: string,
      targetUserId: string,
      input: UpdateUserStatusInput,
    ): Promise<AdminUserDetailsDto> {
      const targetUser = await repo.findUserById(targetUserId);
      if (!targetUser) {
        throw AppError.notFound('User account not found.', ERROR_CODES.NOT_FOUND);
      }

      const resolvedTargetId =
        typeof targetUser._id === 'string' ? targetUser._id : targetUser._id.toString();

      if (actorAdminId === resolvedTargetId && input.status === ACCOUNT_STATUS.SUSPENDED) {
        throw new AppError(
          403,
          'Administrators cannot suspend their own account.',
          ERROR_CODES.SELF_MODERATION_FORBIDDEN,
        );
      }

      if (targetUser.role === USER_ROLE.ADMIN && input.status === ACCOUNT_STATUS.SUSPENDED) {
        const remainingActiveAdmins = await repo.countActiveAdmins(resolvedTargetId);
        if (remainingActiveAdmins <= 0) {
          throw AppError.conflict(
            'Cannot suspend the last active administrator account.',
            ERROR_CODES.LAST_ADMIN_PROTECTED,
          );
        }
      }

      const suspensionReason =
        input.status === ACCOUNT_STATUS.SUSPENDED ? (input.reason?.trim() ?? null) : null;

      const updated = await repo.updateUserAccountStatus(
        resolvedTargetId,
        input.status,
        suspensionReason,
      );

      if (!updated) {
        throw AppError.notFound('User account not found.', ERROR_CODES.NOT_FOUND);
      }

      const doctorProfile = await repo.findDoctorProfileByUserId(resolvedTargetId);
      return serializeAdminUserDetails(updated, doctorProfile);
    },
  };
}

export const adminUsersService = createAdminUsersService();
