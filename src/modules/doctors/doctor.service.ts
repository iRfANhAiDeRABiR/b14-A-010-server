import { Types } from 'mongoose';

import {
  ERROR_CODES,
  type AccountStatus,
  type ConsultationMode,
  type DoctorApplicationStatus,
  type UserRole,
} from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import type { PaginationMeta } from '../../types/pagination.types.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { Clinic } from '../clinics/clinic.model.js';
import type { StoredClinicRecord } from '../clinics/clinic.service.js';
import { Department } from '../departments/department.model.js';
import type { StoredDepartmentRecord } from '../departments/department.service.js';
import type { ExperienceHistoryEntry, QualificationEntry } from '../operator/operator.interface.js';
import { DoctorProfile } from '../operator/operator.model.js';
import { ACCOUNT_STATUS, DOCTOR_APPLICATION_STATUS, USER_ROLE } from '../users/user.constants.js';
import { User } from '../users/user.model.js';
import type {
  DoctorClinicSummaryDto,
  DoctorDepartmentSummaryDto,
  DoctorDetailDto,
  DoctorSortOption,
  DoctorSuggestionsData,
  PublicDoctorDto,
} from './doctor.interface.js';
import type { DoctorSearchQueryInput } from './doctor.validation.js';

export interface PublicCatalogDoctorSource {
  profile: {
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
    clinicalInterests?: string[];
    medicalConditions: string[];
    experienceHistory?: ExperienceHistoryEntry[];
    languages?: string[];
    clinicId?: string | null;
    additionalClinicIds?: string[];
    clinicName?: string | null;
    clinicAddress?: string | null;
    city: string;
    consultationFee: number;
    feeVariesBySlot?: boolean;
    consultationModes: ConsultationMode[];
    averageRating?: number | null;
    totalReviews?: number;
    applicationStatus: DoctorApplicationStatus;
    isVerified: boolean;
  };
  user: {
    _id: { toString(): string } | string;
    name: string;
    profileImage: string | null;
    role: UserRole;
    accountStatus: AccountStatus;
  };
}

export interface DoctorCatalogRepository {
  findEligibleDoctorSources(): Promise<PublicCatalogDoctorSource[]>;
  findEligibleDoctorSourceById(doctorId: string): Promise<PublicCatalogDoctorSource | null>;
  findActiveDepartments(): Promise<StoredDepartmentRecord[]>;
  findActiveClinics(): Promise<StoredClinicRecord[]>;
  /**
   * Optional optimized MongoDB compound query hook (Challenge 04) using a single
   * aggregation pipeline (`$match` -> `$lookup` -> `$sort` -> `$facet` pagination).
   */
  executeCompoundCatalogSearch?(
    query: DoctorSearchQueryInput,
    departments: StoredDepartmentRecord[],
    clinics: StoredClinicRecord[],
  ): Promise<{ items: PublicCatalogDoctorSource[]; total: number } | null>;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function slugifyLabel(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^dept[-_]/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function formatDepartmentFallbackName(
  departmentId: string,
  departmentName?: string | null,
): string {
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

function buildDepartmentMap(
  departments: StoredDepartmentRecord[],
): Map<string, DoctorDepartmentSummaryDto> {
  const map = new Map<string, DoctorDepartmentSummaryDto>();
  for (const dept of departments) {
    const summary: DoctorDepartmentSummaryDto = {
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

function buildClinicMap(clinics: StoredClinicRecord[]): Map<string, DoctorClinicSummaryDto> {
  const map = new Map<string, DoctorClinicSummaryDto>();
  for (const clinic of clinics) {
    const id = typeof clinic._id === 'string' ? clinic._id : clinic._id.toString();
    const summary: DoctorClinicSummaryDto = {
      id,
      name: clinic.name,
      city: clinic.city,
      address: clinic.address,
      image: clinic.image ?? null,
      category: clinic.category,
      ...(clinic.phone?.trim() ? { phone: clinic.phone.trim() } : {}),
      ...(clinic.coordinates ? { coordinates: clinic.coordinates } : {}),
      consultationModes: clinic.consultationModes ?? ['In-Person'],
    };
    map.set(id.toLowerCase(), summary);
    map.set(clinic.slug.toLowerCase(), summary);
  }
  return map;
}

function resolveDoctorDepartment(
  profile: PublicCatalogDoctorSource['profile'],
  deptMap: Map<string, DoctorDepartmentSummaryDto>,
): DoctorDepartmentSummaryDto {
  const byId = deptMap.get(profile.departmentId.trim().toLowerCase());
  if (byId) return byId;

  if (profile.departmentName?.trim()) {
    const byName = deptMap.get(profile.departmentName.trim().toLowerCase());
    if (byName) return byName;
  }

  const fallbackName = formatDepartmentFallbackName(profile.departmentId, profile.departmentName);
  return {
    id: profile.departmentId,
    name: fallbackName,
    slug: slugifyLabel(fallbackName || profile.departmentId),
  };
}

function resolveDoctorClinic(
  profile: PublicCatalogDoctorSource['profile'],
  clinicMap: Map<string, DoctorClinicSummaryDto>,
): DoctorClinicSummaryDto {
  if (profile.clinicId?.trim()) {
    const matched = clinicMap.get(profile.clinicId.trim().toLowerCase());
    if (matched) return matched;
  }

  return {
    id: profile.clinicId?.trim() || `clinic-${slugifyLabel(profile.clinicName || profile.city)}`,
    name: profile.clinicName?.trim() || `${profile.city} Specialist Center`,
    city: profile.city,
    ...(profile.clinicAddress?.trim() ? { address: profile.clinicAddress.trim() } : {}),
    consultationModes: profile.consultationModes ?? ['Online'],
  };
}

function isSourceEligible(source: PublicCatalogDoctorSource): boolean {
  return (
    source.profile.applicationStatus === DOCTOR_APPLICATION_STATUS.APPROVED &&
    source.user.role === USER_ROLE.OPERATOR &&
    source.user.accountStatus === ACCOUNT_STATUS.ACTIVE
  );
}

/**
 * Projects strictly public fields. Never exposes email, private phone,
 * password hashes, verification storage keys, or rejection reasons.
 */
export function serializePublicDoctor(
  source: PublicCatalogDoctorSource,
  deptMap: Map<string, DoctorDepartmentSummaryDto>,
  clinicMap: Map<string, DoctorClinicSummaryDto>,
): PublicDoctorDto {
  const { profile, user } = source;
  const id = typeof profile._id === 'string' ? profile._id : profile._id.toString();
  const totalReviews =
    typeof profile.totalReviews === 'number' && profile.totalReviews > 0
      ? Math.floor(profile.totalReviews)
      : 0;
  const averageRating =
    totalReviews > 0 && typeof profile.averageRating === 'number'
      ? Math.round(profile.averageRating * 10) / 10
      : null;

  return {
    id,
    fullName: user.name,
    professionalTitle: profile.professionalTitle,
    profileImage: user.profileImage && user.profileImage.trim() !== '' ? user.profileImage : null,
    department: resolveDoctorDepartment(profile, deptMap),
    qualifications: (profile.qualifications ?? []).map((q) => q.degree),
    experience: profile.experience,
    clinic: resolveDoctorClinic(profile, clinicMap),
    consultationFee: typeof profile.consultationFee === 'number' ? profile.consultationFee : null,
    feeVariesBySlot: Boolean(profile.feeVariesBySlot),
    consultationModes: profile.consultationModes ?? [],
    averageRating,
    totalReviews,
    isVerified: Boolean(profile.isVerified),
    conditions: profile.medicalConditions ?? [],
  };
}

function serializeDoctorDetail(
  source: PublicCatalogDoctorSource,
  deptMap: Map<string, DoctorDepartmentSummaryDto>,
  clinicMap: Map<string, DoctorClinicSummaryDto>,
): DoctorDetailDto {
  const base = serializePublicDoctor(source, deptMap, clinicMap);
  const { profile } = source;

  const additionalClinics: DoctorClinicSummaryDto[] = [];
  for (const extraId of profile.additionalClinicIds ?? []) {
    const matched = clinicMap.get(extraId.trim().toLowerCase());
    if (matched && matched.id !== base.clinic.id) {
      additionalClinics.push(matched);
    }
  }

  return {
    ...base,
    registrationNumber: profile.registrationNumber || null,
    biography: profile.biography || null,
    clinicalInterests: profile.clinicalInterests ?? profile.medicalConditions ?? [],
    medicalConditions: profile.medicalConditions ?? [],
    education: profile.qualifications ?? [],
    experienceHistory: profile.experienceHistory ?? [],
    languages: profile.languages?.length ? profile.languages : ['English', 'Bengali'],
    additionalClinics,
  };
}

function getMongoSortSpec(sort: DoctorSortOption): Record<string, 1 | -1> {
  switch (sort) {
    case 'fee_asc':
      return { consultationFee: 1, averageRating: -1, _id: 1 };
    case 'fee_desc':
      return { consultationFee: -1, averageRating: -1, _id: 1 };
    case 'experience_desc':
      return { experience: -1, averageRating: -1, _id: 1 };
    case 'reviews_desc':
      return { totalReviews: -1, averageRating: -1, _id: 1 };
    case 'rating':
    default:
      return { averageRating: -1, totalReviews: -1, _id: 1 };
  }
}

function resolveMatchingDepartmentKeys(
  departmentQuery: string,
  departments: StoredDepartmentRecord[],
): Set<string> {
  const target = departmentQuery.trim().toLowerCase();
  const keys = new Set<string>([target, `dept-${target}`, slugifyLabel(target)]);
  for (const dept of departments) {
    const idStr = typeof dept._id === 'string' ? dept._id : dept._id.toString();
    if (
      idStr.toLowerCase() === target ||
      dept.slug.toLowerCase() === target ||
      dept.name.toLowerCase() === target ||
      `dept-${dept.slug.toLowerCase()}` === target
    ) {
      keys.add(idStr.toLowerCase());
      keys.add(dept.slug.toLowerCase());
      keys.add(`dept-${dept.slug.toLowerCase()}`);
      keys.add(dept.name.toLowerCase());
    }
  }
  return keys;
}

function resolveMatchingClinicKeys(
  clinicIdQuery: string,
  clinics: StoredClinicRecord[],
): Set<string> {
  const target = clinicIdQuery.trim().toLowerCase();
  const keys = new Set<string>([target]);
  for (const clinic of clinics) {
    const idStr = typeof clinic._id === 'string' ? clinic._id : clinic._id.toString();
    if (idStr.toLowerCase() === target || clinic.slug.toLowerCase() === target) {
      keys.add(idStr.toLowerCase());
      keys.add(clinic.slug.toLowerCase());
    }
  }
  return keys;
}

const mongooseDoctorCatalogRepo: DoctorCatalogRepository = {
  async findEligibleDoctorSources() {
    const profiles = await DoctorProfile.find({
      applicationStatus: DOCTOR_APPLICATION_STATUS.APPROVED,
    }).lean<PublicCatalogDoctorSource['profile'][]>();

    if (profiles.length === 0) return [];

    const users = await User.find({
      _id: { $in: profiles.map((p) => new Types.ObjectId(p.userId.toString())) },
      role: USER_ROLE.OPERATOR,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
    })
      .select('name profileImage role accountStatus')
      .lean<PublicCatalogDoctorSource['user'][]>();

    const userMap = new Map(users.map((u) => [u._id.toString(), u]));
    const sources: PublicCatalogDoctorSource[] = [];
    for (const profile of profiles) {
      const user = userMap.get(profile.userId.toString());
      if (user) {
        sources.push({ profile, user });
      }
    }
    return sources;
  },

  async findEligibleDoctorSourceById(doctorId) {
    if (!Types.ObjectId.isValid(doctorId)) return null;
    const profile = await DoctorProfile.findOne({
      _id: doctorId,
      applicationStatus: DOCTOR_APPLICATION_STATUS.APPROVED,
    }).lean<PublicCatalogDoctorSource['profile'] | null>();

    if (!profile) return null;

    const user = await User.findOne({
      _id: new Types.ObjectId(profile.userId.toString()),
      role: USER_ROLE.OPERATOR,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
    })
      .select('name profileImage role accountStatus')
      .lean<PublicCatalogDoctorSource['user'] | null>();

    if (!user) return null;
    return { profile, user };
  },

  async findActiveDepartments() {
    return Department.find({ isActive: true }).lean<StoredDepartmentRecord[]>();
  },

  async findActiveClinics() {
    return Clinic.find({ isActive: true }).lean<StoredClinicRecord[]>();
  },

  async executeCompoundCatalogSearch(query, departments, clinics) {
    const baseMatch: Record<string, unknown> = {
      applicationStatus: DOCTOR_APPLICATION_STATUS.APPROVED,
    };

    if (query.excludeId && Types.ObjectId.isValid(query.excludeId)) {
      baseMatch._id = { $ne: new Types.ObjectId(query.excludeId) };
    }

    if (query.department?.trim()) {
      const deptKeys = [...resolveMatchingDepartmentKeys(query.department, departments)];
      const regexes = deptKeys.map((k) => new RegExp(`^${escapeRegex(k)}$`, 'i'));
      baseMatch.$and = [
        ...((baseMatch.$and as Record<string, unknown>[]) ?? []),
        {
          $or: [{ departmentId: { $in: regexes } }, { departmentName: { $in: regexes } }],
        },
      ];
    }

    if (query.clinicId?.trim()) {
      const clinicKeys = [...resolveMatchingClinicKeys(query.clinicId, clinics)];
      const regexes = clinicKeys.map((k) => new RegExp(`^${escapeRegex(k)}$`, 'i'));
      baseMatch.$and = [
        ...((baseMatch.$and as Record<string, unknown>[]) ?? []),
        {
          $or: [{ clinicId: { $in: regexes } }, { additionalClinicIds: { $in: regexes } }],
        },
      ];
    }

    if (query.location?.trim()) {
      const locRegex = new RegExp(escapeRegex(query.location.trim()), 'i');
      baseMatch.$and = [
        ...((baseMatch.$and as Record<string, unknown>[]) ?? []),
        { $or: [{ city: locRegex }, { clinicAddress: locRegex }] },
      ];
    }

    if (typeof query.minFee === 'number' || typeof query.maxFee === 'number') {
      const feeFilter: Record<string, unknown> = { $ne: null };
      if (typeof query.minFee === 'number') feeFilter.$gte = query.minFee;
      if (typeof query.maxFee === 'number') feeFilter.$lte = query.maxFee;
      baseMatch.consultationFee = feeFilter;
    }

    if (query.mode) {
      baseMatch.consultationModes = query.mode;
    }

    if (typeof query.minRating === 'number') {
      baseMatch.totalReviews = { $gt: 0 };
      baseMatch.averageRating = { $gte: query.minRating };
    }

    if (query.condition?.trim()) {
      const condRegex = new RegExp(escapeRegex(query.condition.trim()), 'i');
      baseMatch.$and = [
        ...((baseMatch.$and as Record<string, unknown>[]) ?? []),
        {
          $or: [
            { medicalConditions: condRegex },
            { clinicalInterests: condRegex },
            { specialization: condRegex },
          ],
        },
      ];
    }

    const postUserMatch: Record<string, unknown> = {
      'userDoc.role': USER_ROLE.OPERATOR,
      'userDoc.accountStatus': ACCOUNT_STATUS.ACTIVE,
    };

    if (query.search?.trim()) {
      const searchRegex = new RegExp(escapeRegex(query.search.trim()), 'i');
      postUserMatch.$or = [
        { 'userDoc.name': searchRegex },
        { professionalTitle: searchRegex },
        { departmentName: searchRegex },
        { specialization: searchRegex },
        { clinicName: searchRegex },
        { medicalConditions: searchRegex },
        { 'qualifications.degree': searchRegex },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [facetResult] = await DoctorProfile.aggregate<{
      items: Array<
        PublicCatalogDoctorSource['profile'] & { userDoc: PublicCatalogDoctorSource['user'] }
      >;
      totalCount: Array<{ count: number }>;
    }>([
      { $match: baseMatch },
      {
        $lookup: {
          from: 'users',
          localField: 'userId',
          foreignField: '_id',
          pipeline: [{ $project: { name: 1, profileImage: 1, role: 1, accountStatus: 1 } }],
          as: 'userDoc',
        },
      },
      { $unwind: '$userDoc' },
      { $match: postUserMatch },
      { $sort: getMongoSortSpec(query.sort) },
      {
        $facet: {
          items: [{ $skip: skip }, { $limit: query.limit }],
          totalCount: [{ $count: 'count' }],
        },
      },
    ]);

    const items: PublicCatalogDoctorSource[] = (facetResult?.items ?? []).map((row) => {
      const { userDoc, ...profile } = row;
      return { profile, user: userDoc };
    });
    const total = facetResult?.totalCount[0]?.count ?? 0;

    return { items, total };
  },
};

function compareDoctorsDeterministic(
  a: PublicDoctorDto,
  b: PublicDoctorDto,
  sort: DoctorSortOption,
): number {
  const aRating = a.averageRating ?? -1;
  const bRating = b.averageRating ?? -1;
  const aFee = a.consultationFee ?? Number.MAX_SAFE_INTEGER;
  const bFee = b.consultationFee ?? Number.MAX_SAFE_INTEGER;

  switch (sort) {
    case 'fee_asc':
      return aFee - bFee || bRating - aRating || a.id.localeCompare(b.id);
    case 'fee_desc':
      return (
        (b.consultationFee ?? -1) - (a.consultationFee ?? -1) ||
        bRating - aRating ||
        a.id.localeCompare(b.id)
      );
    case 'experience_desc':
      return b.experience - a.experience || bRating - aRating || a.id.localeCompare(b.id);
    case 'reviews_desc':
      return b.totalReviews - a.totalReviews || bRating - aRating || a.id.localeCompare(b.id);
    case 'rating':
    default:
      return bRating - aRating || b.totalReviews - a.totalReviews || a.id.localeCompare(b.id);
  }
}

function applyInMemoryCompoundFilter(
  sources: PublicCatalogDoctorSource[],
  query: DoctorSearchQueryInput,
  departments: StoredDepartmentRecord[],
  clinics: StoredClinicRecord[],
  deptMap: Map<string, DoctorDepartmentSummaryDto>,
  clinicMap: Map<string, DoctorClinicSummaryDto>,
): PublicDoctorDto[] {
  const deptKeys = query.department?.trim()
    ? resolveMatchingDepartmentKeys(query.department, departments)
    : null;
  const clinicKeys = query.clinicId?.trim()
    ? resolveMatchingClinicKeys(query.clinicId, clinics)
    : null;
  const searchLower = query.search?.trim().toLowerCase() ?? '';
  const conditionLower = query.condition?.trim().toLowerCase() ?? '';
  const locationLower = query.location?.trim().toLowerCase() ?? '';

  const matched: PublicDoctorDto[] = [];

  for (const source of sources) {
    if (!isSourceEligible(source)) continue;

    const dto = serializePublicDoctor(source, deptMap, clinicMap);

    if (query.excludeId?.trim() && dto.id === query.excludeId.trim()) {
      continue;
    }

    if (deptKeys) {
      const doctorDeptMatches =
        deptKeys.has(dto.department.id.toLowerCase()) ||
        deptKeys.has(dto.department.slug.toLowerCase()) ||
        deptKeys.has(dto.department.name.toLowerCase()) ||
        deptKeys.has(source.profile.departmentId.trim().toLowerCase());
      if (!doctorDeptMatches) continue;
    }

    if (clinicKeys) {
      // Strictly check affiliated clinic IDs — NEVER fall back to city matching
      const affiliatedIds = [
        source.profile.clinicId?.trim().toLowerCase() ?? '',
        dto.clinic.id.toLowerCase(),
        ...(source.profile.additionalClinicIds ?? []).map((id) => id.trim().toLowerCase()),
      ].filter(Boolean);
      const clinicMatches = affiliatedIds.some((id) => clinicKeys.has(id));
      if (!clinicMatches) continue;
    }

    if (locationLower) {
      const locHay =
        `${source.profile.city} ${dto.clinic.city} ${dto.clinic.address ?? ''}`.toLowerCase();
      if (!locHay.includes(locationLower)) continue;
    }

    if (typeof query.minFee === 'number') {
      if (dto.consultationFee === null || dto.consultationFee < query.minFee) continue;
    }
    if (typeof query.maxFee === 'number') {
      if (dto.consultationFee === null || dto.consultationFee > query.maxFee) continue;
    }

    if (query.mode && !dto.consultationModes.includes(query.mode)) {
      continue;
    }

    if (typeof query.minRating === 'number') {
      if (
        dto.totalReviews <= 0 ||
        dto.averageRating === null ||
        dto.averageRating < query.minRating
      ) {
        continue;
      }
    }

    if (conditionLower) {
      const condHay = [
        ...dto.conditions,
        ...(source.profile.clinicalInterests ?? []),
        source.profile.specialization,
      ]
        .join(' ')
        .toLowerCase();
      if (!condHay.includes(conditionLower)) continue;
    }

    if (searchLower) {
      const searchHay = [
        dto.fullName,
        dto.professionalTitle,
        dto.department.name,
        source.profile.specialization,
        dto.clinic.name,
        ...dto.qualifications,
        ...dto.conditions,
      ]
        .join(' ')
        .toLowerCase();
      if (!searchHay.includes(searchLower)) continue;
    }

    matched.push(dto);
  }

  matched.sort((a, b) => compareDoctorsDeterministic(a, b, query.sort));
  return matched;
}

export interface DoctorServiceDependencies {
  repo?: DoctorCatalogRepository;
}

export function createDoctorService(deps: DoctorServiceDependencies = {}) {
  const repo = deps.repo ?? mongooseDoctorCatalogRepo;

  return {
    async searchDoctors(query: DoctorSearchQueryInput): Promise<{
      data: PublicDoctorDto[];
      meta: PaginationMeta;
    }> {
      const [departments, clinics] = await Promise.all([
        repo.findActiveDepartments(),
        repo.findActiveClinics(),
      ]);
      const deptMap = buildDepartmentMap(departments);
      const clinicMap = buildClinicMap(clinics);

      if (repo.executeCompoundCatalogSearch) {
        const compoundResult = await repo.executeCompoundCatalogSearch(query, departments, clinics);
        if (compoundResult) {
          return {
            data: compoundResult.items.map((src) => serializePublicDoctor(src, deptMap, clinicMap)),
            meta: buildPaginationMeta({
              page: query.page,
              limit: query.limit,
              total: compoundResult.total,
            }),
          };
        }
      }

      const sources = await repo.findEligibleDoctorSources();
      const filteredSorted = applyInMemoryCompoundFilter(
        sources,
        query,
        departments,
        clinics,
        deptMap,
        clinicMap,
      );

      const total = filteredSorted.length;
      const start = (query.page - 1) * query.limit;
      return {
        data: filteredSorted.slice(start, start + query.limit),
        meta: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
      };
    },

    async getFeaturedDoctors(limit = 4): Promise<PublicDoctorDto[]> {
      const [sources, departments, clinics] = await Promise.all([
        repo.findEligibleDoctorSources(),
        repo.findActiveDepartments(),
        repo.findActiveClinics(),
      ]);
      const deptMap = buildDepartmentMap(departments);
      const clinicMap = buildClinicMap(clinics);

      const eligible = sources
        .filter((s) => isSourceEligible(s) && s.profile.isVerified)
        .map((s) => serializePublicDoctor(s, deptMap, clinicMap));

      eligible.sort((a, b) => compareDoctorsDeterministic(a, b, 'rating'));
      return eligible.slice(0, limit);
    },

    async getDoctorById(doctorId: string): Promise<DoctorDetailDto> {
      const [source, departments, clinics] = await Promise.all([
        repo.findEligibleDoctorSourceById(doctorId),
        repo.findActiveDepartments(),
        repo.findActiveClinics(),
      ]);

      if (!source || !isSourceEligible(source)) {
        throw AppError.notFound('Medical specialist not found.', ERROR_CODES.NOT_FOUND);
      }

      const deptMap = buildDepartmentMap(departments);
      const clinicMap = buildClinicMap(clinics);
      return serializeDoctorDetail(source, deptMap, clinicMap);
    },

    async getRelatedDoctors(doctorId: string, limit = 4): Promise<PublicDoctorDto[]> {
      const [target, allSources, departments, clinics] = await Promise.all([
        repo.findEligibleDoctorSourceById(doctorId),
        repo.findEligibleDoctorSources(),
        repo.findActiveDepartments(),
        repo.findActiveClinics(),
      ]);

      if (!target || !isSourceEligible(target)) {
        throw AppError.notFound('Medical specialist not found.', ERROR_CODES.NOT_FOUND);
      }

      const deptMap = buildDepartmentMap(departments);
      const clinicMap = buildClinicMap(clinics);
      const targetDto = serializePublicDoctor(target, deptMap, clinicMap);

      const candidates = allSources
        .filter(isSourceEligible)
        .map((s) => serializePublicDoctor(s, deptMap, clinicMap))
        .filter(
          (doc) =>
            doc.id !== targetDto.id &&
            doc.department.slug.toLowerCase() === targetDto.department.slug.toLowerCase(),
        );

      candidates.sort((a, b) => {
        const aSameCity =
          a.clinic.city.toLowerCase() === targetDto.clinic.city.toLowerCase() ? 1 : 0;
        const bSameCity =
          b.clinic.city.toLowerCase() === targetDto.clinic.city.toLowerCase() ? 1 : 0;
        return bSameCity - aSameCity || compareDoctorsDeterministic(a, b, 'rating');
      });

      return candidates.slice(0, limit);
    },

    async getSuggestions(search: string, limit = 6): Promise<DoctorSuggestionsData> {
      const [sources, departments, clinics] = await Promise.all([
        repo.findEligibleDoctorSources(),
        repo.findActiveDepartments(),
        repo.findActiveClinics(),
      ]);

      const q = search.trim().toLowerCase();
      const deptMap = buildDepartmentMap(departments);
      const clinicMap = buildClinicMap(clinics);

      const matchedDepartments = departments
        .filter(
          (d) =>
            d.isActive && (d.name.toLowerCase().includes(q) || d.slug.toLowerCase().includes(q)),
        )
        .slice(0, limit)
        .map((d) => ({ name: d.name, slug: d.slug }));

      const eligibleDtos = sources
        .filter(isSourceEligible)
        .map((s) => serializePublicDoctor(s, deptMap, clinicMap));

      const matchedDoctors = eligibleDtos
        .filter(
          (d) =>
            d.fullName.toLowerCase().includes(q) ||
            d.professionalTitle.toLowerCase().includes(q) ||
            d.department.name.toLowerCase().includes(q),
        )
        .slice(0, limit)
        .map((d) => ({
          id: d.id,
          fullName: d.fullName,
          departmentName: d.department.name,
          city: d.clinic.city,
        }));

      const seenConditions = new Set<string>();
      const matchedConditions: Array<{ label: string; department?: string }> = [];
      for (const doc of eligibleDtos) {
        for (const cond of doc.conditions) {
          const lower = cond.toLowerCase();
          if (lower.includes(q) && !seenConditions.has(lower)) {
            seenConditions.add(lower);
            matchedConditions.push({ label: cond, department: doc.department.name });
            if (matchedConditions.length >= limit) break;
          }
        }
        if (matchedConditions.length >= limit) break;
      }

      return {
        departments: matchedDepartments,
        doctors: matchedDoctors,
        conditions: matchedConditions,
      };
    },

    async getLocations(): Promise<string[]> {
      const sources = await repo.findEligibleDoctorSources();
      const citySet = new Set<string>();
      for (const source of sources) {
        if (!isSourceEligible(source)) continue;
        const city = source.profile.city?.trim();
        if (city) citySet.add(city);
      }
      return [...citySet].sort((a, b) => a.localeCompare(b));
    },
  };
}

export const doctorService = createDoctorService();
