import { Types } from 'mongoose';

import {
  ERROR_CODES,
  type ClinicCategory,
  type ConsultationMode,
} from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import type { PaginationMeta } from '../../types/pagination.types.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { Department } from '../departments/department.model.js';
import type { StoredDepartmentRecord } from '../departments/department.service.js';
import { DoctorProfile } from '../operator/operator.model.js';
import { ACCOUNT_STATUS, DOCTOR_APPLICATION_STATUS, USER_ROLE } from '../users/user.constants.js';
import { User } from '../users/user.model.js';
import type {
  ClinicCoordinates,
  ClinicDepartmentSummaryDto,
  PublicClinicDto,
} from './clinic.interface.js';
import { Clinic } from './clinic.model.js';
import type { ClinicsQueryInput } from './clinic.validation.js';

export interface StoredClinicRecord {
  _id: { toString(): string } | string;
  name: string;
  slug: string;
  category: ClinicCategory;
  description: string;
  image?: string | null;
  city: string;
  address: string;
  departmentSlugs: string[];
  availableServices: string[];
  consultationModes: ConsultationMode[];
  phone?: string | null;
  email?: string | null;
  openingHours?: string | null;
  coordinates?: ClinicCoordinates | null;
  isActive: boolean;
}

export interface ClinicRepository {
  findActiveClinics(): Promise<StoredClinicRecord[]>;
  findActiveClinicByIdOrSlug(idOrSlug: string): Promise<StoredClinicRecord | null>;
  findActiveDepartments(): Promise<StoredDepartmentRecord[]>;
  countEligibleDoctorsByClinicKeys(): Promise<Map<string, number>>;
}

function isValidCoordinates(coords?: ClinicCoordinates | null): coords is ClinicCoordinates {
  return (
    Boolean(coords) &&
    typeof coords!.lat === 'number' &&
    typeof coords!.lng === 'number' &&
    Number.isFinite(coords!.lat) &&
    Number.isFinite(coords!.lng) &&
    coords!.lat >= -90 &&
    coords!.lat <= 90 &&
    coords!.lng >= -180 &&
    coords!.lng <= 180
  );
}

const mongooseClinicRepo: ClinicRepository = {
  async findActiveClinics() {
    return Clinic.find({ isActive: true }).sort({ name: 1, _id: 1 }).lean<StoredClinicRecord[]>();
  },

  async findActiveClinicByIdOrSlug(idOrSlug) {
    const trimmed = idOrSlug.trim();
    if (!trimmed) return null;

    if (Types.ObjectId.isValid(trimmed)) {
      const byId = await Clinic.findOne({
        _id: trimmed,
        isActive: true,
      }).lean<StoredClinicRecord | null>();
      if (byId) return byId;
    }

    return Clinic.findOne({
      slug: trimmed.toLowerCase(),
      isActive: true,
    }).lean<StoredClinicRecord | null>();
  },

  async findActiveDepartments() {
    return Department.find({ isActive: true }).lean<StoredDepartmentRecord[]>();
  },

  async countEligibleDoctorsByClinicKeys() {
    const profiles = await DoctorProfile.find({
      applicationStatus: DOCTOR_APPLICATION_STATUS.APPROVED,
    })
      .select('userId clinicId additionalClinicIds')
      .lean<
        Array<{ userId: Types.ObjectId; clinicId?: string | null; additionalClinicIds?: string[] }>
      >();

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
      const affiliatedKeys = new Set<string>();
      if (profile.clinicId?.trim()) {
        affiliatedKeys.add(profile.clinicId.trim().toLowerCase());
      }
      for (const extra of profile.additionalClinicIds ?? []) {
        if (extra?.trim()) affiliatedKeys.add(extra.trim().toLowerCase());
      }
      for (const key of affiliatedKeys) {
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }

    return counts;
  },
};

function buildDepartmentLookup(
  departments: StoredDepartmentRecord[],
): Map<string, ClinicDepartmentSummaryDto> {
  const map = new Map<string, ClinicDepartmentSummaryDto>();
  for (const dept of departments) {
    const summary: ClinicDepartmentSummaryDto = {
      id: typeof dept._id === 'string' ? dept._id : dept._id.toString(),
      name: dept.name,
      slug: dept.slug,
    };
    map.set(summary.id.toLowerCase(), summary);
    map.set(summary.slug.toLowerCase(), summary);
    map.set(`dept-${summary.slug.toLowerCase()}`, summary);
    map.set(summary.name.toLowerCase(), summary);
  }
  return map;
}

function serializePublicClinic(
  clinic: StoredClinicRecord,
  deptLookup: Map<string, ClinicDepartmentSummaryDto>,
  doctorCounts: Map<string, number>,
): PublicClinicDto {
  const id = typeof clinic._id === 'string' ? clinic._id : clinic._id.toString();

  const resolvedDepartments: ClinicDepartmentSummaryDto[] = [];
  const seenDeptIds = new Set<string>();
  for (const slugOrId of clinic.departmentSlugs ?? []) {
    const key = slugOrId.trim().toLowerCase();
    const matched = deptLookup.get(key);
    if (matched && !seenDeptIds.has(matched.id)) {
      seenDeptIds.add(matched.id);
      resolvedDepartments.push(matched);
    }
  }

  // Strictly match by clinic id or slug — never city-matching
  const countKeys = new Set([id.toLowerCase(), clinic.slug.toLowerCase()]);
  let affiliatedCount = 0;
  for (const key of countKeys) {
    affiliatedCount += doctorCounts.get(key) ?? 0;
  }

  return {
    id,
    name: clinic.name,
    category: clinic.category,
    description: clinic.description,
    image: clinic.image && clinic.image.trim() !== '' ? clinic.image.trim() : null,
    city: clinic.city,
    address: clinic.address,
    departments: resolvedDepartments,
    availableServices: clinic.availableServices ?? [],
    doctorCount: affiliatedCount,
    consultationModes: clinic.consultationModes ?? ['In-Person'],
    ...(clinic.phone?.trim() ? { phone: clinic.phone.trim() } : {}),
    ...(clinic.email?.trim() ? { email: clinic.email.trim() } : {}),
    ...(clinic.openingHours?.trim() ? { openingHours: clinic.openingHours.trim() } : {}),
    ...(isValidCoordinates(clinic.coordinates)
      ? { coordinates: { lat: clinic.coordinates.lat, lng: clinic.coordinates.lng } }
      : {}),
  };
}

export interface ClinicServiceDependencies {
  repo?: ClinicRepository;
}

export function createClinicService(deps: ClinicServiceDependencies = {}) {
  const repo = deps.repo ?? mongooseClinicRepo;

  return {
    async listPublicClinics(query: ClinicsQueryInput): Promise<{
      data: PublicClinicDto[];
      meta: PaginationMeta;
    }> {
      const [clinics, departments, doctorCounts] = await Promise.all([
        repo.findActiveClinics(),
        repo.findActiveDepartments(),
        repo.countEligibleDoctorsByClinicKeys(),
      ]);

      const deptLookup = buildDepartmentLookup(departments);
      const serialized = clinics.map((c) => serializePublicClinic(c, deptLookup, doctorCounts));

      const searchLower = query.search?.trim().toLowerCase() ?? '';
      const locationLower = query.location?.trim().toLowerCase() ?? '';
      const deptLower = query.department?.trim().toLowerCase() ?? '';

      const filtered = serialized.filter((clinic) => {
        if (query.category && clinic.category !== query.category) {
          return false;
        }
        if (locationLower) {
          const locHay = `${clinic.city} ${clinic.address}`.toLowerCase();
          if (!locHay.includes(locationLower)) return false;
        }
        if (deptLower) {
          const matchesDept = clinic.departments.some(
            (d) =>
              d.slug.toLowerCase() === deptLower ||
              d.name.toLowerCase() === deptLower ||
              d.id.toLowerCase() === deptLower,
          );
          if (!matchesDept) return false;
        }
        if (searchLower) {
          const hay = [
            clinic.name,
            clinic.description,
            clinic.city,
            clinic.address,
            clinic.category,
            ...clinic.availableServices,
            ...clinic.departments.map((d) => d.name),
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      });

      const total = filtered.length;
      const start = (query.page - 1) * query.limit;
      const pageItems = filtered.slice(start, start + query.limit);

      return {
        data: pageItems,
        meta: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
      };
    },

    async getPublicClinicById(clinicId: string): Promise<PublicClinicDto> {
      const [clinic, departments, doctorCounts] = await Promise.all([
        repo.findActiveClinicByIdOrSlug(clinicId),
        repo.findActiveDepartments(),
        repo.countEligibleDoctorsByClinicKeys(),
      ]);

      if (!clinic) {
        throw AppError.notFound('Medical center or clinic not found.', ERROR_CODES.NOT_FOUND);
      }

      const deptLookup = buildDepartmentLookup(departments);
      return serializePublicClinic(clinic, deptLookup, doctorCounts);
    },
  };
}

export const clinicService = createClinicService();
