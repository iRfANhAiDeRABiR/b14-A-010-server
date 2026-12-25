import { Types } from 'mongoose';

import { getEnv } from '../../config/env.js';
import {
  ERROR_CODES,
  UPLOAD_LIMITS,
  type AccountStatus,
  type DoctorApplicationStatus,
} from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import type { PaginationMeta } from '../../types/pagination.types.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import {
  createDiskPrivateStorage,
  type PrivateStorageProvider,
} from '../../utils/privateStorage.js';
import { DoctorProfile, VerificationDocument } from '../operator/operator.model.js';
import {
  serializeVerificationDocument,
  type StoredDoctorProfileRecord,
  type StoredVerificationDocRecord,
} from '../operator/operator.service.js';
import { ACCOUNT_STATUS, DOCTOR_APPLICATION_STATUS } from '../users/user.constants.js';
import { User } from '../users/user.model.js';
import type {
  AdminDoctorItemDto,
  AdminDoctorSummary,
  CredentialDocumentStreamResult,
  DoctorReviewDetailsDto,
} from './admin.interface.js';
import type {
  AdminDoctorsQueryInput,
  ApproveDoctorInput,
  RejectDoctorInput,
  VerifyDoctorInput,
} from './admin.validation.js';
import type { StoredAdminUserRecord } from './adminUsers.service.js';

export interface JoinedDoctorRecord {
  profile: StoredDoctorProfileRecord;
  user: StoredAdminUserRecord;
}

export interface AdminDoctorsRepository {
  findAllJoinedDoctors(): Promise<JoinedDoctorRecord[]>;
  findDoctorById(doctorId: string): Promise<JoinedDoctorRecord | null>;
  findDocumentsByIds(documentIds: string[]): Promise<StoredVerificationDocRecord[]>;
  findDocumentWithStorageKey(
    doctorId: string,
    documentId: string,
  ): Promise<StoredVerificationDocRecord | null>;
  approveDoctorProfile(doctorId: string, reviewedBy: string): Promise<JoinedDoctorRecord | null>;
  rejectDoctorProfile(
    doctorId: string,
    reviewedBy: string,
    reason: string,
  ): Promise<JoinedDoctorRecord | null>;
  updateDoctorVerificationBadge(
    doctorId: string,
    isVerified: boolean,
  ): Promise<JoinedDoctorRecord | null>;
}

const SAFE_CREDENTIAL_MIME_TYPES = new Set<string>(UPLOAD_LIMITS.CREDENTIAL_ALLOWED_MIME_TYPES);

function toIso(value?: Date | string | null): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string' && value.length > 0) return value;
  return new Date().toISOString();
}

function toNullableIso(value?: Date | string | null): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return value;
}

function formatDepartmentLabel(departmentId: string, departmentName?: string | null): string {
  if (departmentName?.trim()) return departmentName.trim();
  const cleaned = departmentId
    .replace(/^dept[-_]/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return cleaned
    .split(/\s+/)
    .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

const mongooseAdminDoctorsRepo: AdminDoctorsRepository = {
  async findAllJoinedDoctors() {
    const profiles = await DoctorProfile.find({}).lean<StoredDoctorProfileRecord[]>();
    if (profiles.length === 0) return [];

    const userIds = profiles.map((p) => new Types.ObjectId(p.userId.toString()));
    const users = await User.find({ _id: { $in: userIds } })
      .select(
        'name email profileImage phone role accountStatus suspensionReason tokenVersion createdAt updatedAt',
      )
      .lean<StoredAdminUserRecord[]>();

    const userMap = new Map<string, StoredAdminUserRecord>(users.map((u) => [u._id.toString(), u]));

    const joined: JoinedDoctorRecord[] = [];
    for (const profile of profiles) {
      const user = userMap.get(profile.userId.toString());
      if (user) {
        joined.push({ profile, user });
      }
    }
    return joined;
  },

  async findDoctorById(doctorId) {
    if (!Types.ObjectId.isValid(doctorId)) {
      return null;
    }
    const profile = await DoctorProfile.findById(doctorId).lean<StoredDoctorProfileRecord | null>();
    if (!profile) return null;

    const user = await User.findById(profile.userId)
      .select(
        'name email profileImage phone role accountStatus suspensionReason tokenVersion createdAt updatedAt',
      )
      .lean<StoredAdminUserRecord | null>();
    if (!user) return null;

    return { profile, user };
  },

  async findDocumentsByIds(documentIds) {
    const validIds = documentIds.filter((id) => Types.ObjectId.isValid(id));
    if (validIds.length === 0) return [];
    return VerificationDocument.find({
      _id: { $in: validIds.map((id) => new Types.ObjectId(id)) },
    }).lean<StoredVerificationDocRecord[]>();
  },

  async findDocumentWithStorageKey(doctorId, documentId) {
    if (!Types.ObjectId.isValid(doctorId) || !Types.ObjectId.isValid(documentId)) {
      return null;
    }
    const profile = await DoctorProfile.findById(doctorId)
      .select('userId documentIds')
      .lean<Pick<StoredDoctorProfileRecord, 'userId' | 'documentIds'> | null>();
    if (!profile) return null;

    const attached = (profile.documentIds ?? []).some((id) => id.toString() === documentId);
    if (!attached) return null;

    return VerificationDocument.findOne({
      _id: new Types.ObjectId(documentId),
      userId: new Types.ObjectId(profile.userId.toString()),
    })
      .select('+storageKey')
      .lean<StoredVerificationDocRecord | null>();
  },

  async approveDoctorProfile(doctorId, reviewedBy) {
    if (!Types.ObjectId.isValid(doctorId)) return null;
    const now = new Date();
    const updatedProfile = await DoctorProfile.findByIdAndUpdate(
      doctorId,
      {
        $set: {
          applicationStatus: DOCTOR_APPLICATION_STATUS.APPROVED,
          rejectionReason: null,
          reviewedAt: now,
          reviewedBy: Types.ObjectId.isValid(reviewedBy) ? new Types.ObjectId(reviewedBy) : null,
        },
      },
      { new: true, runValidators: true },
    ).lean<StoredDoctorProfileRecord | null>();

    if (!updatedProfile) return null;

    const updatedUser = await User.findByIdAndUpdate(
      updatedProfile.userId,
      {
        $set: {
          professionalApplicationStatus: DOCTOR_APPLICATION_STATUS.APPROVED,
        },
      },
      { new: true },
    )
      .select(
        'name email profileImage phone role accountStatus suspensionReason tokenVersion createdAt updatedAt',
      )
      .lean<StoredAdminUserRecord | null>();

    if (!updatedUser) return null;
    return { profile: updatedProfile, user: updatedUser };
  },

  async rejectDoctorProfile(doctorId, reviewedBy, reason) {
    if (!Types.ObjectId.isValid(doctorId)) return null;
    const now = new Date();
    const updatedProfile = await DoctorProfile.findByIdAndUpdate(
      doctorId,
      {
        $set: {
          applicationStatus: DOCTOR_APPLICATION_STATUS.REJECTED,
          isVerified: false,
          rejectionReason: reason,
          reviewedAt: now,
          reviewedBy: Types.ObjectId.isValid(reviewedBy) ? new Types.ObjectId(reviewedBy) : null,
        },
      },
      { new: true, runValidators: true },
    ).lean<StoredDoctorProfileRecord | null>();

    if (!updatedProfile) return null;

    const updatedUser = await User.findByIdAndUpdate(
      updatedProfile.userId,
      {
        $set: {
          professionalApplicationStatus: DOCTOR_APPLICATION_STATUS.REJECTED,
          isVerified: false,
        },
      },
      { new: true },
    )
      .select(
        'name email profileImage phone role accountStatus suspensionReason tokenVersion createdAt updatedAt',
      )
      .lean<StoredAdminUserRecord | null>();

    if (!updatedUser) return null;
    return { profile: updatedProfile, user: updatedUser };
  },

  async updateDoctorVerificationBadge(doctorId, isVerified) {
    if (!Types.ObjectId.isValid(doctorId)) return null;
    const updatedProfile = await DoctorProfile.findByIdAndUpdate(
      doctorId,
      { $set: { isVerified } },
      { new: true, runValidators: true },
    ).lean<StoredDoctorProfileRecord | null>();

    if (!updatedProfile) return null;

    const updatedUser = await User.findByIdAndUpdate(
      updatedProfile.userId,
      { $set: { isVerified } },
      { new: true },
    )
      .select(
        'name email profileImage phone role accountStatus suspensionReason tokenVersion createdAt updatedAt',
      )
      .lean<StoredAdminUserRecord | null>();

    if (!updatedUser) return null;
    return { profile: updatedProfile, user: updatedUser };
  },
};

function serializeAdminDoctorItem(joined: JoinedDoctorRecord): AdminDoctorItemDto {
  const { profile, user } = joined;
  return {
    id: typeof profile._id === 'string' ? profile._id : profile._id.toString(),
    userId: typeof user._id === 'string' ? user._id : user._id.toString(),
    name: user.name,
    email: user.email,
    profileImage: user.profileImage && user.profileImage.trim() !== '' ? user.profileImage : null,
    professionalTitle: profile.professionalTitle,
    departmentId: profile.departmentId,
    departmentName: formatDepartmentLabel(profile.departmentId, profile.departmentName),
    registrationNumber: profile.registrationNumber,
    experience: profile.experience,
    applicationStatus: profile.applicationStatus,
    isVerified: Boolean(profile.isVerified),
    accountStatus: user.accountStatus,
    submittedAt: toIso(profile.submittedAt ?? profile.createdAt),
    reviewedAt: toNullableIso(profile.reviewedAt),
  };
}

function serializeDoctorReviewDetails(
  joined: JoinedDoctorRecord,
  documents: StoredVerificationDocRecord[],
): DoctorReviewDetailsDto {
  const { profile, user } = joined;
  return {
    ...serializeAdminDoctorItem(joined),
    phone: user.phone && user.phone.trim() !== '' ? user.phone : null,
    specialization: profile.specialization,
    biography: profile.biography,
    medicalConditions: profile.medicalConditions ?? [],
    qualifications: profile.qualifications ?? [],
    clinicId: profile.clinicId ?? null,
    clinicName: profile.clinicName ?? null,
    clinicAddress: profile.clinicAddress ?? null,
    city: profile.city,
    consultationFee: profile.consultationFee,
    consultationModes: profile.consultationModes ?? [],
    documents: documents.map(serializeVerificationDocument),
    rejectionReason: profile.rejectionReason ?? null,
    previousDecision: profile.previousDecision ?? null,
    resubmittedAt: toNullableIso(profile.resubmittedAt),
    suspensionReason:
      user.accountStatus === ACCOUNT_STATUS.SUSPENDED && user.suspensionReason
        ? user.suspensionReason
        : null,
  };
}

function computeDoctorSummary(all: JoinedDoctorRecord[]): AdminDoctorSummary {
  let pendingApplications = 0;
  let approvedDoctors = 0;
  let rejectedApplications = 0;
  let verifiedDoctors = 0;
  let suspendedDoctors = 0;

  for (const { profile, user } of all) {
    if (profile.applicationStatus === DOCTOR_APPLICATION_STATUS.PENDING) pendingApplications += 1;
    if (profile.applicationStatus === DOCTOR_APPLICATION_STATUS.APPROVED) approvedDoctors += 1;
    if (profile.applicationStatus === DOCTOR_APPLICATION_STATUS.REJECTED) rejectedApplications += 1;
    if (profile.isVerified) verifiedDoctors += 1;
    if (user.accountStatus === ACCOUNT_STATUS.SUSPENDED) suspendedDoctors += 1;
  }

  return {
    totalDoctors: all.length,
    pendingApplications,
    approvedDoctors,
    rejectedApplications,
    verifiedDoctors,
    suspendedDoctors,
  };
}

function filterAndSortDoctors(
  records: JoinedDoctorRecord[],
  query: AdminDoctorsQueryInput,
): JoinedDoctorRecord[] {
  const searchLower = query.search?.trim().toLowerCase() ?? '';

  const filtered = records.filter(({ profile, user }) => {
    if (query.applicationStatus && profile.applicationStatus !== query.applicationStatus) {
      return false;
    }
    if (query.departmentId?.trim() && profile.departmentId !== query.departmentId.trim()) {
      return false;
    }
    if (typeof query.isVerified === 'boolean' && Boolean(profile.isVerified) !== query.isVerified) {
      return false;
    }
    if (query.accountStatus && user.accountStatus !== query.accountStatus) {
      return false;
    }
    if (searchLower) {
      const haystack = [
        user.name,
        user.email,
        profile.professionalTitle,
        profile.registrationNumber,
        profile.specialization,
        profile.departmentName ?? '',
        profile.clinicName ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(searchLower)) {
        return false;
      }
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    const aTime = new Date(a.profile.submittedAt ?? a.profile.createdAt ?? 0).getTime();
    const bTime = new Date(b.profile.submittedAt ?? b.profile.createdAt ?? 0).getTime();
    switch (query.sort) {
      case 'oldest':
        return aTime - bTime;
      case 'name_asc':
        return a.user.name.localeCompare(b.user.name);
      case 'experience_desc':
        return b.profile.experience - a.profile.experience || bTime - aTime;
      case 'newest':
      default:
        return bTime - aTime;
    }
  });

  return sorted;
}

export interface AdminDoctorsServiceDependencies {
  repo?: AdminDoctorsRepository;
  storage?: PrivateStorageProvider;
}

export function createAdminDoctorsService(deps: AdminDoctorsServiceDependencies = {}) {
  const repo = deps.repo ?? mongooseAdminDoctorsRepo;
  const storage = deps.storage ?? createDiskPrivateStorage(() => getEnv().privateUploadDir);

  async function buildDetails(joined: JoinedDoctorRecord): Promise<DoctorReviewDetailsDto> {
    const docIds = (joined.profile.documentIds ?? []).map((id) =>
      typeof id === 'string' ? id : id.toString(),
    );
    const docs = docIds.length > 0 ? await repo.findDocumentsByIds(docIds) : [];
    return serializeDoctorReviewDetails(joined, docs);
  }

  return {
    async listDoctors(query: AdminDoctorsQueryInput): Promise<{
      data: AdminDoctorItemDto[];
      meta: PaginationMeta;
      summary: AdminDoctorSummary;
    }> {
      const all = await repo.findAllJoinedDoctors();
      const summary = computeDoctorSummary(all);
      const filtered = filterAndSortDoctors(all, query);
      const total = filtered.length;
      const start = (query.page - 1) * query.limit;
      const pageItems = filtered.slice(start, start + query.limit);

      return {
        data: pageItems.map(serializeAdminDoctorItem),
        meta: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
        summary,
      };
    },

    async getDoctorDetails(doctorId: string): Promise<DoctorReviewDetailsDto> {
      const joined = await repo.findDoctorById(doctorId);
      if (!joined) {
        throw AppError.notFound('Doctor application not found.', ERROR_CODES.NOT_FOUND);
      }
      return buildDetails(joined);
    },

    async getCredentialDocumentStream(
      doctorId: string,
      documentId: string,
    ): Promise<CredentialDocumentStreamResult> {
      const doc = await repo.findDocumentWithStorageKey(doctorId, documentId);
      if (!doc || !doc.storageKey) {
        throw AppError.notFound(
          'Verification document not found for this specialist.',
          ERROR_CODES.NOT_FOUND,
        );
      }

      if (!SAFE_CREDENTIAL_MIME_TYPES.has(doc.mimeType)) {
        throw new AppError(
          415,
          'This document format is not supported for secure credential preview.',
          ERROR_CODES.UNSUPPORTED_DOCUMENT_TYPE,
        );
      }

      let buffer: Buffer;
      try {
        buffer = await storage.readDocument(doc.storageKey);
      } catch {
        throw AppError.notFound(
          'Verification document binary could not be located in secure storage.',
          ERROR_CODES.NOT_FOUND,
        );
      }

      return {
        buffer,
        mimeType: doc.mimeType,
        fileName: doc.fileName,
        fileSize: buffer.byteLength,
      };
    },

    async approveDoctor(
      doctorId: string,
      actorAdminId: string,
      _input: ApproveDoctorInput,
    ): Promise<DoctorReviewDetailsDto> {
      const existing = await repo.findDoctorById(doctorId);
      if (!existing) {
        throw AppError.notFound('Doctor application not found.', ERROR_CODES.NOT_FOUND);
      }

      if (existing.profile.applicationStatus === DOCTOR_APPLICATION_STATUS.APPROVED) {
        throw AppError.conflict(
          'This specialist application has already been approved.',
          ERROR_CODES.INVALID_STATE_TRANSITION,
        );
      }

      const updated = await repo.approveDoctorProfile(doctorId, actorAdminId);
      if (!updated) {
        throw AppError.notFound('Doctor application not found.', ERROR_CODES.NOT_FOUND);
      }

      return buildDetails(updated);
    },

    async rejectDoctor(
      doctorId: string,
      actorAdminId: string,
      input: RejectDoctorInput,
    ): Promise<DoctorReviewDetailsDto> {
      const existing = await repo.findDoctorById(doctorId);
      if (!existing) {
        throw AppError.notFound('Doctor application not found.', ERROR_CODES.NOT_FOUND);
      }

      const updated = await repo.rejectDoctorProfile(doctorId, actorAdminId, input.reason.trim());
      if (!updated) {
        throw AppError.notFound('Doctor application not found.', ERROR_CODES.NOT_FOUND);
      }

      return buildDetails(updated);
    },

    async verifyDoctor(
      doctorId: string,
      input: VerifyDoctorInput,
    ): Promise<DoctorReviewDetailsDto> {
      const existing = await repo.findDoctorById(doctorId);
      if (!existing) {
        throw AppError.notFound('Doctor application not found.', ERROR_CODES.NOT_FOUND);
      }

      if (input.isVerified) {
        if (existing.profile.applicationStatus !== DOCTOR_APPLICATION_STATUS.APPROVED) {
          throw AppError.conflict(
            'A specialist application must be approved before awarding a verification badge.',
            ERROR_CODES.INVALID_STATE_TRANSITION,
          );
        }
        if (existing.user.accountStatus !== ACCOUNT_STATUS.ACTIVE) {
          throw AppError.conflict(
            'Cannot award a verification badge to a suspended specialist account.',
            ERROR_CODES.INVALID_STATE_TRANSITION,
          );
        }
      }

      const updated = await repo.updateDoctorVerificationBadge(doctorId, input.isVerified);
      if (!updated) {
        throw AppError.notFound('Doctor application not found.', ERROR_CODES.NOT_FOUND);
      }

      return buildDetails(updated);
    },
  };
}

export const adminDoctorsService = createAdminDoctorsService();
export type { AccountStatus, DoctorApplicationStatus };
