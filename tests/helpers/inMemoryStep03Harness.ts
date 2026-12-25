import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createApp } from '../../src/app.js';
import type { AccountStatus, UserRole } from '../../src/constants/app.constants.js';
import { createAuthenticateMiddleware } from '../../src/middlewares/authenticate.js';
import type {
  AdminDoctorsRepository,
  JoinedDoctorRecord,
} from '../../src/modules/admin/adminDoctors.service.js';
import type {
  AdminUsersRepository,
  StoredAdminUserRecord,
} from '../../src/modules/admin/adminUsers.service.js';
import type {
  OperatorRepository,
  StoredDoctorProfileRecord,
  StoredVerificationDocRecord,
} from '../../src/modules/operator/operator.service.js';
import type {
  ProfileRepository,
  ProfileUserRecord,
} from '../../src/modules/profile/profile.service.js';
import {
  ACCOUNT_STATUS,
  DOCTOR_APPLICATION_STATUS,
  USER_ROLE,
} from '../../src/modules/users/user.constants.js';
import type { StoredDoctorApplicationStatus } from '../../src/modules/users/user.interface.js';
import type { SupportedMimeType } from '../../src/utils/fileValidation.js';
import type { ImgBBUploadResult } from '../../src/utils/imgbb.js';
import { generateAccessToken } from '../../src/utils/jwt.js';
import { createDiskPrivateStorage } from '../../src/utils/privateStorage.js';
import { TEST_JWT_SECRET } from './inMemoryAuthRepo.js';

export interface InMemoryUserRecord {
  _id: string;
  name: string;
  email: string;
  phone: string | null;
  bio: string | null;
  profileImage: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
  suspensionReason: string | null;
  professionalApplicationStatus: StoredDoctorApplicationStatus;
  isVerified: boolean;
  tokenVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

export const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

export const VALID_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

export const VALID_PDF_BYTES = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n',
  'utf8',
);

export const SPOOFED_HTML_BYTES = Buffer.from(
  '<!DOCTYPE html><html><body><script>alert(1)</script></body></html>',
  'utf8',
);

export async function createStep03TestHarness(options?: {
  imgbbApiKey?: string;
  uploadToImgBB?: (params: {
    buffer: Buffer;
    fileName: string;
    mimeType: SupportedMimeType;
    apiKey: string;
  }) => Promise<ImgBBUploadResult>;
}) {
  const tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'caresync-step03-'));
  const storage = createDiskPrivateStorage(() => tempStorageDir);

  const users = new Map<string, InMemoryUserRecord>();
  const profiles = new Map<string, StoredDoctorProfileRecord>();
  const documents = new Map<string, StoredVerificationDocRecord>();

  function seedUser(
    input: Partial<InMemoryUserRecord> & {
      name: string;
      email: string;
      role: UserRole;
    },
  ): { user: InMemoryUserRecord; token: string } {
    const id = input._id ?? crypto.randomBytes(12).toString('hex');
    const now = input.createdAt ?? new Date();
    const record: InMemoryUserRecord = {
      _id: id,
      name: input.name,
      email: input.email.toLowerCase(),
      phone: input.phone ?? null,
      bio: input.bio ?? null,
      profileImage: input.profileImage ?? null,
      role: input.role,
      accountStatus: input.accountStatus ?? ACCOUNT_STATUS.ACTIVE,
      suspensionReason: input.suspensionReason ?? null,
      professionalApplicationStatus:
        input.professionalApplicationStatus ??
        (input.role === USER_ROLE.OPERATOR
          ? DOCTOR_APPLICATION_STATUS.NOT_SUBMITTED
          : DOCTOR_APPLICATION_STATUS.NOT_SUBMITTED),
      isVerified: input.isVerified ?? false,
      tokenVersion: input.tokenVersion ?? 0,
      createdAt: now,
      updatedAt: input.updatedAt ?? now,
    };
    users.set(id, record);
    const token = generateAccessToken(
      { sub: id, role: record.role, tokenVersion: record.tokenVersion },
      { secret: TEST_JWT_SECRET },
    );
    return { user: record, token };
  }

  const authenticateMiddleware = createAuthenticateMiddleware({
    findUserById: async (userId) => {
      const found = users.get(userId);
      return found ? { ...found } : null;
    },
    getJwtSecret: () => TEST_JWT_SECRET,
    getCookieName: () => 'caresync_access',
  });

  const profileRepo: ProfileRepository = {
    async findProfileById(userId) {
      const found = users.get(userId);
      return found ? ({ ...found } as ProfileUserRecord) : null;
    },
    async updateEditableFields(userId, payload) {
      const found = users.get(userId);
      if (!found) return null;
      found.name = payload.name;
      found.phone = payload.phone;
      found.bio = payload.bio;
      found.updatedAt = new Date();
      return { ...found } as ProfileUserRecord;
    },
    async updateAvatarUrl(userId, profileImage) {
      const found = users.get(userId);
      if (!found) return null;
      found.profileImage = profileImage;
      found.updatedAt = new Date();
      return { ...found } as ProfileUserRecord;
    },
  };

  const operatorRepo: OperatorRepository = {
    async findProfileByUserId(userId) {
      for (const profile of profiles.values()) {
        if (String(profile.userId) === userId) {
          return { ...profile };
        }
      }
      return null;
    },
    async findProfileByRegistrationNumber(registrationNumber, excludeUserId) {
      const lower = registrationNumber.toLowerCase();
      for (const profile of profiles.values()) {
        if (
          profile.registrationNumber.toLowerCase() === lower &&
          String(profile.userId) !== excludeUserId
        ) {
          return { ...profile };
        }
      }
      return null;
    },
    async upsertDoctorProfile(userId, payload) {
      let existingId: string | null = null;
      for (const [id, profile] of profiles.entries()) {
        if (String(profile.userId) === userId) {
          existingId = id;
          break;
        }
      }
      const id = existingId ?? crypto.randomBytes(12).toString('hex');
      const now = new Date();
      const existing = existingId ? profiles.get(existingId) : undefined;
      const saved: StoredDoctorProfileRecord = {
        ...payload,
        _id: id,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      profiles.set(id, saved);
      return { ...saved };
    },
    async createVerificationDocument(payload) {
      const id = crypto.randomBytes(12).toString('hex');
      const doc: StoredVerificationDocRecord = {
        _id: id,
        userId: payload.userId,
        category: payload.category,
        fileName: payload.fileName,
        storageKey: payload.storageKey,
        fileSize: payload.fileSize,
        mimeType: payload.mimeType,
        uploadedAt: new Date(),
      };
      documents.set(id, doc);
      return { ...doc };
    },
    async findOwnedDocumentsByIds(userId, documentIds) {
      const found: StoredVerificationDocRecord[] = [];
      for (const id of documentIds) {
        const doc = documents.get(id);
        if (doc && String(doc.userId) === userId) {
          found.push({ ...doc });
        }
      }
      return found;
    },
    async syncUserApplicationState(userId, state) {
      const user = users.get(userId);
      if (user) {
        user.professionalApplicationStatus = state.professionalApplicationStatus;
        user.isVerified = state.isVerified;
        user.updatedAt = new Date();
      }
    },
  };

  const adminUsersRepo: AdminUsersRepository = {
    async findUsersPaginated({ page, limit, sort, search, role, status }) {
      let list = [...users.values()];
      if (role) list = list.filter((u) => u.role === role);
      if (status) list = list.filter((u) => u.accountStatus === status);
      if (search?.trim()) {
        const q = search.trim().toLowerCase();
        list = list.filter(
          (u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
        );
      }
      list.sort((a, b) => {
        if (sort === 'oldest') return a.createdAt.getTime() - b.createdAt.getTime();
        if (sort === 'name_asc') return a.name.localeCompare(b.name);
        if (sort === 'name_desc') return b.name.localeCompare(a.name);
        return b.createdAt.getTime() - a.createdAt.getTime();
      });
      const total = list.length;
      const start = (page - 1) * limit;
      return {
        items: list.slice(start, start + limit).map((u) => ({ ...u }) as StoredAdminUserRecord),
        total,
      };
    },
    async getUserSummaryCounts() {
      const list = [...users.values()];
      return {
        totalUsers: list.length,
        patientCount: list.filter((u) => u.role === USER_ROLE.PATIENT).length,
        operatorCount: list.filter((u) => u.role === USER_ROLE.OPERATOR).length,
        adminCount: list.filter((u) => u.role === USER_ROLE.ADMIN).length,
        suspendedCount: list.filter((u) => u.accountStatus === ACCOUNT_STATUS.SUSPENDED).length,
      };
    },
    async findUserById(userId) {
      const found = users.get(userId);
      return found ? ({ ...found } as StoredAdminUserRecord) : null;
    },
    async findDoctorProfileByUserId(userId) {
      return operatorRepo.findProfileByUserId(userId);
    },
    async countActiveAdmins(excludeUserId) {
      return [...users.values()].filter(
        (u) =>
          u.role === USER_ROLE.ADMIN &&
          u.accountStatus === ACCOUNT_STATUS.ACTIVE &&
          u._id !== excludeUserId,
      ).length;
    },
    async updateUserRole(userId, role) {
      const found = users.get(userId);
      if (!found) return null;
      found.role = role;
      found.tokenVersion += 1;
      found.updatedAt = new Date();
      return { ...found } as StoredAdminUserRecord;
    },
    async updateUserAccountStatus(userId, status, suspensionReason) {
      const found = users.get(userId);
      if (!found) return null;
      found.accountStatus = status;
      found.suspensionReason = suspensionReason;
      found.tokenVersion += 1;
      found.updatedAt = new Date();
      return { ...found } as StoredAdminUserRecord;
    },
  };

  const adminDoctorsRepo: AdminDoctorsRepository = {
    async findAllJoinedDoctors() {
      const joined: JoinedDoctorRecord[] = [];
      for (const profile of profiles.values()) {
        const user = users.get(String(profile.userId));
        if (user) {
          joined.push({ profile: { ...profile }, user: { ...user } });
        }
      }
      return joined;
    },
    async findDoctorById(doctorId) {
      const profile = profiles.get(doctorId);
      if (!profile) return null;
      const user = users.get(String(profile.userId));
      if (!user) return null;
      return { profile: { ...profile }, user: { ...user } };
    },
    async findDocumentsByIds(documentIds) {
      return documentIds
        .map((id) => documents.get(id))
        .filter((d): d is StoredVerificationDocRecord => Boolean(d))
        .map((d) => ({ ...d }));
    },
    async findDocumentWithStorageKey(doctorId, documentId) {
      const profile = profiles.get(doctorId);
      if (!profile) return null;
      const attached = (profile.documentIds ?? []).some((id) => String(id) === documentId);
      if (!attached) return null;
      const doc = documents.get(documentId);
      if (!doc || String(doc.userId) !== String(profile.userId)) return null;
      return { ...doc };
    },
    async approveDoctorProfile(doctorId, reviewedBy) {
      const profile = profiles.get(doctorId);
      if (!profile) return null;
      const user = users.get(String(profile.userId));
      if (!user) return null;
      profile.applicationStatus = DOCTOR_APPLICATION_STATUS.APPROVED;
      profile.rejectionReason = null;
      profile.reviewedAt = new Date();
      profile.reviewedBy = reviewedBy;
      user.professionalApplicationStatus = DOCTOR_APPLICATION_STATUS.APPROVED;
      return { profile: { ...profile }, user: { ...user } };
    },
    async rejectDoctorProfile(doctorId, reviewedBy, reason) {
      const profile = profiles.get(doctorId);
      if (!profile) return null;
      const user = users.get(String(profile.userId));
      if (!user) return null;
      profile.applicationStatus = DOCTOR_APPLICATION_STATUS.REJECTED;
      profile.isVerified = false;
      profile.rejectionReason = reason;
      profile.reviewedAt = new Date();
      profile.reviewedBy = reviewedBy;
      user.professionalApplicationStatus = DOCTOR_APPLICATION_STATUS.REJECTED;
      user.isVerified = false;
      return { profile: { ...profile }, user: { ...user } };
    },
    async updateDoctorVerificationBadge(doctorId, isVerified) {
      const profile = profiles.get(doctorId);
      if (!profile) return null;
      const user = users.get(String(profile.userId));
      if (!user) return null;
      profile.isVerified = isVerified;
      user.isVerified = isVerified;
      return { profile: { ...profile }, user: { ...user } };
    },
  };

  const app = createApp({
    isProduction: false,
    enableRateLimit: false,
    enableCsrfProtection: false,
    profileRouterOptions: {
      authenticateMiddleware,
      serviceDeps: {
        repo: profileRepo,
        getImgBBApiKey: () => options?.imgbbApiKey ?? 'test-imgbb-key',
        ...(options?.uploadToImgBB ? { uploadToImgBB: options.uploadToImgBB } : {}),
      },
    },
    operatorRouterOptions: {
      authenticateMiddleware,
      serviceDeps: {
        repo: operatorRepo,
        storage,
      },
    },
    adminRouterOptions: {
      authenticateMiddleware,
      controllerDeps: {
        usersServiceDeps: { repo: adminUsersRepo },
        doctorsServiceDeps: { repo: adminDoctorsRepo, storage },
      },
    },
  });

  return {
    app,
    users,
    profiles,
    documents,
    seedUser,
    cleanup: async () => {
      await fs.rm(tempStorageDir, { recursive: true, force: true });
    },
  };
}
