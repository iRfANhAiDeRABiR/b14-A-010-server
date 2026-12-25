import { Types } from 'mongoose';

import { getEnv } from '../../config/env.js';
import {
  ERROR_CODES,
  type ConsultationMode,
  type DoctorApplicationStatus,
  type VerificationDocumentCategory,
} from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import { validateCredentialUploadFile } from '../../utils/fileValidation.js';
import {
  createDiskPrivateStorage,
  type PrivateStorageProvider,
} from '../../utils/privateStorage.js';
import { DOCTOR_APPLICATION_STATUS } from '../users/user.constants.js';
import { User } from '../users/user.model.js';
import type {
  OperatorProfileDto,
  QualificationEntry,
  UploadedVerificationDocumentDto,
} from './operator.interface.js';
import { DoctorProfile, VerificationDocument } from './operator.model.js';
import type { SubmitOperatorApplicationInput } from './operator.validation.js';

export interface StoredVerificationDocRecord {
  _id: { toString(): string } | string;
  userId: { toString(): string } | string;
  category: VerificationDocumentCategory;
  fileName: string;
  storageKey?: string;
  fileSize: number;
  mimeType: string;
  uploadedAt: Date | string;
}

export interface StoredDoctorProfileRecord {
  _id: { toString(): string } | string;
  userId: { toString(): string } | string;
  professionalTitle: string;
  departmentId: string;
  departmentName?: string | null;
  specialization: string;
  qualifications: QualificationEntry[];
  experience: number;
  registrationNumber: string;
  biography: string;
  medicalConditions: string[];
  clinicId?: string | null;
  clinicName?: string | null;
  clinicAddress?: string | null;
  city: string;
  consultationFee: number;
  consultationModes: ConsultationMode[];
  documentIds: Array<{ toString(): string } | string>;
  applicationStatus: DoctorApplicationStatus;
  isVerified: boolean;
  rejectionReason?: string | null;
  previousDecision?: string | null;
  submittedAt?: Date | string | null;
  resubmittedAt?: Date | string | null;
  reviewedAt?: Date | string | null;
  reviewedBy?: { toString(): string } | string | null;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface OperatorRepository {
  findProfileByUserId(userId: string): Promise<StoredDoctorProfileRecord | null>;
  findProfileByRegistrationNumber(
    registrationNumber: string,
    excludeUserId: string,
  ): Promise<StoredDoctorProfileRecord | null>;
  upsertDoctorProfile(
    userId: string,
    payload: Omit<StoredDoctorProfileRecord, '_id' | 'createdAt' | 'updatedAt'>,
  ): Promise<StoredDoctorProfileRecord>;
  createVerificationDocument(payload: {
    userId: string;
    category: VerificationDocumentCategory;
    fileName: string;
    storageKey: string;
    fileSize: number;
    mimeType: string;
  }): Promise<StoredVerificationDocRecord>;
  findOwnedDocumentsByIds(
    userId: string,
    documentIds: string[],
  ): Promise<StoredVerificationDocRecord[]>;
  syncUserApplicationState(
    userId: string,
    state: {
      professionalApplicationStatus: 'pending' | 'approved' | 'rejected';
      isVerified: boolean;
    },
  ): Promise<void>;
}

const mongooseOperatorRepo: OperatorRepository = {
  async findProfileByUserId(userId) {
    return DoctorProfile.findOne({ userId }).lean<StoredDoctorProfileRecord | null>();
  },

  async findProfileByRegistrationNumber(registrationNumber, excludeUserId) {
    return DoctorProfile.findOne({
      registrationNumber: {
        $regex: `^${registrationNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
        $options: 'i',
      },
      userId: { $ne: excludeUserId },
    }).lean<StoredDoctorProfileRecord | null>();
  },

  async upsertDoctorProfile(userId, payload) {
    const doc = await DoctorProfile.findOneAndUpdate(
      { userId },
      {
        $set: {
          ...payload,
          userId: new Types.ObjectId(userId),
          documentIds: payload.documentIds.map((id) => new Types.ObjectId(id.toString())),
        },
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    ).lean<StoredDoctorProfileRecord>();
    return doc;
  },

  async createVerificationDocument(payload) {
    const created = await VerificationDocument.create({
      userId: new Types.ObjectId(payload.userId),
      category: payload.category,
      fileName: payload.fileName,
      storageKey: payload.storageKey,
      fileSize: payload.fileSize,
      mimeType: payload.mimeType,
      uploadedAt: new Date(),
    });
    return created.toObject() as unknown as StoredVerificationDocRecord;
  },

  async findOwnedDocumentsByIds(userId, documentIds) {
    const validObjectIds = documentIds.filter((id) => Types.ObjectId.isValid(id));
    if (validObjectIds.length !== documentIds.length) {
      return [];
    }
    return VerificationDocument.find({
      _id: { $in: validObjectIds.map((id) => new Types.ObjectId(id)) },
      userId: new Types.ObjectId(userId),
    }).lean<StoredVerificationDocRecord[]>();
  },

  async syncUserApplicationState(userId, state) {
    await User.updateOne(
      { _id: userId },
      {
        $set: {
          professionalApplicationStatus: state.professionalApplicationStatus,
          isVerified: state.isVerified,
        },
      },
    );
  },
};

export function serializeVerificationDocument(
  doc: StoredVerificationDocRecord,
): UploadedVerificationDocumentDto {
  return {
    id: typeof doc._id === 'string' ? doc._id : doc._id.toString(),
    category: doc.category,
    fileName: doc.fileName,
    fileSize: doc.fileSize,
    mimeType: doc.mimeType,
    uploadedAt:
      doc.uploadedAt instanceof Date
        ? doc.uploadedAt.toISOString()
        : String(doc.uploadedAt ?? new Date().toISOString()),
  };
}

function formatDepartmentLabel(departmentId: string, departmentName?: string | null): string {
  if (departmentName?.trim()) {
    return departmentName.trim();
  }
  const cleaned = departmentId
    .replace(/^dept[-_]/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return cleaned
    .split(/\s+/)
    .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

export function serializeOperatorProfile(
  profile: StoredDoctorProfileRecord,
  documents: StoredVerificationDocRecord[],
  accountActive = true,
): OperatorProfileDto {
  return {
    id: typeof profile._id === 'string' ? profile._id : profile._id.toString(),
    applicationStatus: profile.applicationStatus,
    isVerified: Boolean(profile.isVerified),
    canManageSlots: accountActive && profile.applicationStatus === 'approved',
    rejectionReason: profile.rejectionReason ?? null,
    submittedAt:
      profile.submittedAt instanceof Date
        ? profile.submittedAt.toISOString()
        : (profile.submittedAt ?? null),
    reviewedAt:
      profile.reviewedAt instanceof Date
        ? profile.reviewedAt.toISOString()
        : (profile.reviewedAt ?? null),
    professionalTitle: profile.professionalTitle,
    departmentId: profile.departmentId,
    departmentName: formatDepartmentLabel(profile.departmentId, profile.departmentName),
    specialization: profile.specialization,
    experience: profile.experience,
    registrationNumber: profile.registrationNumber,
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
  };
}

export interface OperatorServiceDependencies {
  repo?: OperatorRepository;
  storage?: PrivateStorageProvider;
}

export function createOperatorService(deps: OperatorServiceDependencies = {}) {
  const repo = deps.repo ?? mongooseOperatorRepo;
  const storage = deps.storage ?? createDiskPrivateStorage(() => getEnv().privateUploadDir);

  return {
    async getOperatorProfile(userId: string): Promise<OperatorProfileDto> {
      const profile = await repo.findProfileByUserId(userId);
      if (!profile) {
        throw AppError.notFound(
          'Professional profile has not been submitted yet.',
          ERROR_CODES.NOT_FOUND,
        );
      }

      const docIdStrings = (profile.documentIds ?? []).map((id) =>
        typeof id === 'string' ? id : id.toString(),
      );
      const docs =
        docIdStrings.length > 0 ? await repo.findOwnedDocumentsByIds(userId, docIdStrings) : [];

      return serializeOperatorProfile(profile, docs, true);
    },

    async uploadVerificationDocument(params: {
      userId: string;
      category: VerificationDocumentCategory;
      file: Express.Multer.File | undefined;
    }): Promise<UploadedVerificationDocumentDto> {
      const validatedFile = validateCredentialUploadFile(params.file);

      const { storageKey } = await storage.saveDocument({
        buffer: validatedFile.buffer,
        mimeType: validatedFile.mimeType,
      });

      const saved = await repo.createVerificationDocument({
        userId: params.userId,
        category: params.category,
        fileName: validatedFile.fileName,
        storageKey,
        fileSize: validatedFile.fileSize,
        mimeType: validatedFile.mimeType,
      });

      return serializeVerificationDocument(saved);
    },

    async submitOrResubmitApplication(
      userId: string,
      input: SubmitOperatorApplicationInput,
    ): Promise<OperatorProfileDto> {
      const uniqueDocumentIds = [...new Set(input.documentIds)];
      const ownedDocs = await repo.findOwnedDocumentsByIds(userId, uniqueDocumentIds);

      if (ownedDocs.length !== uniqueDocumentIds.length) {
        throw AppError.badRequest(
          'One or more verification documents do not exist or do not belong to your account.',
          ERROR_CODES.VALIDATION_ERROR,
        );
      }

      const normalizedRegistration = input.registrationNumber.trim();
      const duplicateRegistration = await repo.findProfileByRegistrationNumber(
        normalizedRegistration,
        userId,
      );
      if (duplicateRegistration) {
        throw AppError.conflict(
          'A specialist profile with this medical registration number already exists.',
          ERROR_CODES.REGISTRATION_NUMBER_EXISTS,
        );
      }

      const existing = await repo.findProfileByUserId(userId);
      const now = new Date();
      const isResubmission = Boolean(existing && existing.applicationStatus === 'rejected');

      const savedProfile = await repo.upsertDoctorProfile(userId, {
        userId,
        professionalTitle: input.professionalTitle.trim(),
        departmentId: input.departmentId.trim(),
        departmentName: formatDepartmentLabel(input.departmentId.trim()),
        specialization: input.specialization.trim(),
        qualifications: input.qualifications,
        experience: input.experience,
        registrationNumber: normalizedRegistration,
        biography: input.biography.trim(),
        medicalConditions: (input.medicalConditions ?? []).map((c) => c.trim()).filter(Boolean),
        clinicId: input.clinicId?.trim() || null,
        clinicName: input.clinicRequestName?.trim() || existing?.clinicName || null,
        clinicAddress: input.clinicAddress?.trim() || null,
        city: input.city.trim(),
        consultationFee: input.consultationFee,
        consultationModes: [...new Set(input.consultationModes)],
        documentIds: uniqueDocumentIds,
        // Always enforce server-controlled pending review state on submission/resubmission
        applicationStatus: DOCTOR_APPLICATION_STATUS.PENDING,
        isVerified: false,
        rejectionReason: null,
        previousDecision: isResubmission
          ? `Rejected: ${existing?.rejectionReason ?? 'Resubmitted after changes'}`
          : (existing?.previousDecision ?? null),
        submittedAt: existing?.submittedAt ?? now,
        resubmittedAt: isResubmission ? now : (existing?.resubmittedAt ?? null),
        reviewedAt: null,
        reviewedBy: null,
      });

      await repo.syncUserApplicationState(userId, {
        professionalApplicationStatus: DOCTOR_APPLICATION_STATUS.PENDING,
        isVerified: false,
      });

      return serializeOperatorProfile(savedProfile, ownedDocs, true);
    },
  };
}

export const operatorService = createOperatorService();
