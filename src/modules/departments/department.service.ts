import { Types } from 'mongoose';

import { DEPARTMENT_ICON_KEYS, ERROR_CODES } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import { DoctorProfile } from '../operator/operator.model.js';
import { ACCOUNT_STATUS, DOCTOR_APPLICATION_STATUS, USER_ROLE } from '../users/user.constants.js';
import { User } from '../users/user.model.js';
import type {
  AdminDepartmentDto,
  AdminDepartmentSummary,
  PublicDepartmentDto,
} from './department.interface.js';
import { Department } from './department.model.js';
import type {
  AdminDepartmentsQueryInput,
  CreateDepartmentInput,
  UpdateDepartmentInput,
} from './department.validation.js';

export interface StoredDepartmentRecord {
  _id: { toString(): string } | string;
  name: string;
  slug: string;
  description: string;
  icon?: string;
  isActive: boolean;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface DepartmentRepository {
  findAllDepartments(): Promise<StoredDepartmentRecord[]>;
  findDepartmentById(id: string): Promise<StoredDepartmentRecord | null>;
  findConflictingDepartment(params: {
    name?: string;
    slug?: string;
    excludeId?: string;
  }): Promise<StoredDepartmentRecord | null>;
  createDepartment(payload: CreateDepartmentInput): Promise<StoredDepartmentRecord>;
  updateDepartment(
    id: string,
    payload: UpdateDepartmentInput,
  ): Promise<StoredDepartmentRecord | null>;
  deleteDepartment(id: string): Promise<boolean>;
  countEligibleDoctorsByDepartmentKeys(): Promise<Map<string, number>>;
  countAnyDoctorsReferencingDepartment(dept: StoredDepartmentRecord): Promise<number>;
}

const VALID_ICON_SET = new Set<string>(DEPARTMENT_ICON_KEYS);

function normalizeIcon(icon?: string): string {
  const trimmed = icon?.trim() ?? '';
  return VALID_ICON_SET.has(trimmed) ? trimmed : 'stethoscope';
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toIso(value?: Date | string): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string' && value.length > 0) return value;
  return new Date().toISOString();
}

export function resolveDepartmentDoctorCount(
  dept: StoredDepartmentRecord,
  countMap: Map<string, number>,
): number {
  const idStr = typeof dept._id === 'string' ? dept._id : dept._id.toString();
  const keys = new Set([
    idStr.toLowerCase(),
    dept.slug.toLowerCase(),
    `dept-${dept.slug.toLowerCase()}`,
    dept.name.toLowerCase(),
  ]);
  let total = 0;
  for (const key of keys) {
    total += countMap.get(key) ?? 0;
  }
  return total;
}

const mongooseDepartmentRepo: DepartmentRepository = {
  async findAllDepartments() {
    return Department.find({}).lean<StoredDepartmentRecord[]>();
  },

  async findDepartmentById(id) {
    if (!Types.ObjectId.isValid(id)) return null;
    return Department.findById(id).lean<StoredDepartmentRecord | null>();
  },

  async findConflictingDepartment({ name, slug, excludeId }) {
    const orClauses: Record<string, unknown>[] = [];
    if (name) {
      orClauses.push({ name: new RegExp(`^${escapeRegex(name.trim())}$`, 'i') });
    }
    if (slug) {
      orClauses.push({ slug: slug.trim().toLowerCase() });
    }
    if (orClauses.length === 0) return null;

    const filter: Record<string, unknown> = { $or: orClauses };
    if (excludeId && Types.ObjectId.isValid(excludeId)) {
      filter._id = { $ne: new Types.ObjectId(excludeId) };
    }
    return Department.findOne(filter).lean<StoredDepartmentRecord | null>();
  },

  async createDepartment(payload) {
    const created = await Department.create({
      name: payload.name.trim(),
      slug: payload.slug.trim().toLowerCase(),
      description: payload.description.trim(),
      icon: normalizeIcon(payload.icon),
      isActive: payload.isActive,
    });
    return created.toObject() as unknown as StoredDepartmentRecord;
  },

  async updateDepartment(id, payload) {
    if (!Types.ObjectId.isValid(id)) return null;
    const updateSet: Record<string, unknown> = {};
    if (payload.name !== undefined) updateSet.name = payload.name.trim();
    if (payload.slug !== undefined) updateSet.slug = payload.slug.trim().toLowerCase();
    if (payload.description !== undefined) updateSet.description = payload.description.trim();
    if (payload.icon !== undefined) updateSet.icon = normalizeIcon(payload.icon);
    if (payload.isActive !== undefined) updateSet.isActive = payload.isActive;

    return Department.findByIdAndUpdate(
      id,
      { $set: updateSet },
      { new: true, runValidators: true },
    ).lean<StoredDepartmentRecord | null>();
  },

  async deleteDepartment(id) {
    if (!Types.ObjectId.isValid(id)) return false;
    const deleted = await Department.findByIdAndDelete(id);
    return Boolean(deleted);
  },

  async countEligibleDoctorsByDepartmentKeys() {
    const profiles = await DoctorProfile.find({
      applicationStatus: DOCTOR_APPLICATION_STATUS.APPROVED,
    })
      .select('userId departmentId')
      .lean<Array<{ userId: Types.ObjectId; departmentId: string }>>();

    if (profiles.length === 0) return new Map();

    const activeUsers = await User.find({
      _id: { $in: profiles.map((p) => p.userId) },
      role: USER_ROLE.OPERATOR,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
    })
      .select('_id')
      .lean<Array<{ _id: Types.ObjectId }>>();

    const activeUserIds = new Set(activeUsers.map((u) => u._id.toString()));
    const counts = new Map<string, number>();

    for (const profile of profiles) {
      if (!activeUserIds.has(profile.userId.toString())) continue;
      const key = profile.departmentId.trim().toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    return counts;
  },

  async countAnyDoctorsReferencingDepartment(dept) {
    const idStr = typeof dept._id === 'string' ? dept._id : dept._id.toString();
    const candidates = [idStr, dept.slug, `dept-${dept.slug}`, dept.name];
    return DoctorProfile.countDocuments({
      $or: [
        { departmentId: { $in: candidates } },
        { departmentName: new RegExp(`^${escapeRegex(dept.name)}$`, 'i') },
      ],
    });
  },
};

function serializePublicDepartment(
  dept: StoredDepartmentRecord,
  doctorCount: number,
): PublicDepartmentDto {
  return {
    id: typeof dept._id === 'string' ? dept._id : dept._id.toString(),
    name: dept.name,
    slug: dept.slug,
    description: dept.description,
    icon: normalizeIcon(dept.icon),
    doctorCount,
    isActive: dept.isActive,
  };
}

function serializeAdminDepartment(
  dept: StoredDepartmentRecord,
  doctorCount: number,
): AdminDepartmentDto {
  return {
    ...serializePublicDepartment(dept, doctorCount),
    createdAt: toIso(dept.createdAt),
    updatedAt: toIso(dept.updatedAt ?? dept.createdAt),
  };
}

export interface DepartmentServiceDependencies {
  repo?: DepartmentRepository;
}

export function createDepartmentService(deps: DepartmentServiceDependencies = {}) {
  const repo = deps.repo ?? mongooseDepartmentRepo;

  return {
    async getPublicDepartments(): Promise<PublicDepartmentDto[]> {
      const [all, countMap] = await Promise.all([
        repo.findAllDepartments(),
        repo.countEligibleDoctorsByDepartmentKeys(),
      ]);

      return all
        .filter((d) => d.isActive)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((d) => serializePublicDepartment(d, resolveDepartmentDoctorCount(d, countMap)));
    },

    async listAdminDepartments(query: AdminDepartmentsQueryInput): Promise<{
      data: AdminDepartmentDto[];
      summary: AdminDepartmentSummary;
    }> {
      const [all, countMap] = await Promise.all([
        repo.findAllDepartments(),
        repo.countEligibleDoctorsByDepartmentKeys(),
      ]);

      let activeDepartments = 0;
      let inactiveDepartments = 0;
      let assignedDoctorsCount = 0;

      const withCounts = all.map((dept) => {
        const count = resolveDepartmentDoctorCount(dept, countMap);
        if (dept.isActive) activeDepartments += 1;
        else inactiveDepartments += 1;
        assignedDoctorsCount += count;
        return { dept, count };
      });

      const searchLower = query.search?.trim().toLowerCase() ?? '';
      const filtered = withCounts.filter(({ dept }) => {
        if (typeof query.isActive === 'boolean' && dept.isActive !== query.isActive) {
          return false;
        }
        if (searchLower) {
          const hay = `${dept.name} ${dept.slug} ${dept.description}`.toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      });

      filtered.sort((a, b) => {
        if (query.sort === 'newest') {
          const aTime = new Date(a.dept.createdAt ?? 0).getTime();
          const bTime = new Date(b.dept.createdAt ?? 0).getTime();
          return bTime - aTime || a.dept.name.localeCompare(b.dept.name);
        }
        return a.dept.name.localeCompare(b.dept.name);
      });

      return {
        data: filtered.map(({ dept, count }) => serializeAdminDepartment(dept, count)),
        summary: {
          totalDepartments: all.length,
          activeDepartments,
          inactiveDepartments,
          assignedDoctorsCount,
        },
      };
    },

    async createDepartment(input: CreateDepartmentInput): Promise<AdminDepartmentDto> {
      const conflict = await repo.findConflictingDepartment({
        name: input.name,
        slug: input.slug,
      });
      if (conflict) {
        throw AppError.conflict(
          'A medical department with this name or slug already exists.',
          ERROR_CODES.DUPLICATE_RESOURCE,
        );
      }

      const created = await repo.createDepartment(input);
      return serializeAdminDepartment(created, 0);
    },

    async updateDepartment(id: string, input: UpdateDepartmentInput): Promise<AdminDepartmentDto> {
      const existing = await repo.findDepartmentById(id);
      if (!existing) {
        throw AppError.notFound('Medical department not found.', ERROR_CODES.NOT_FOUND);
      }

      if (input.name !== undefined || input.slug !== undefined) {
        const conflict = await repo.findConflictingDepartment({
          name: input.name,
          slug: input.slug,
          excludeId: id,
        });
        if (conflict) {
          throw AppError.conflict(
            'Another medical department already uses this name or slug.',
            ERROR_CODES.DUPLICATE_RESOURCE,
          );
        }
      }

      const updated = await repo.updateDepartment(id, input);
      if (!updated) {
        throw AppError.notFound('Medical department not found.', ERROR_CODES.NOT_FOUND);
      }

      const countMap = await repo.countEligibleDoctorsByDepartmentKeys();
      return serializeAdminDepartment(updated, resolveDepartmentDoctorCount(updated, countMap));
    },

    async deleteDepartment(id: string): Promise<void> {
      const existing = await repo.findDepartmentById(id);
      if (!existing) {
        throw AppError.notFound('Medical department not found.', ERROR_CODES.NOT_FOUND);
      }

      const referencedCount = await repo.countAnyDoctorsReferencingDepartment(existing);
      if (referencedCount > 0) {
        throw AppError.conflict(
          `Cannot delete "${existing.name}" because ${referencedCount} specialist profile(s) reference it. Deactivate the department or reassign specialists first.`,
          ERROR_CODES.DEPARTMENT_IN_USE,
        );
      }

      await repo.deleteDepartment(id);
    },
  };
}

export const departmentService = createDepartmentService();
