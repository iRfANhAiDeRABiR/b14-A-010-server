import crypto from 'node:crypto';

import { createApp } from '../../src/app.js';
import type {
  AccountStatus,
  DoctorApplicationStatus,
  UserRole,
} from '../../src/constants/app.constants.js';
import { createAuthenticateMiddleware } from '../../src/middlewares/authenticate.js';
import type {
  ClinicRepository,
  StoredClinicRecord,
} from '../../src/modules/clinics/clinic.service.js';
import type {
  DepartmentRepository,
  StoredDepartmentRecord,
} from '../../src/modules/departments/department.service.js';
import type {
  DoctorCatalogRepository,
  PublicCatalogDoctorSource,
} from '../../src/modules/doctors/doctor.service.js';
import type { HomepageMetricsProvider } from '../../src/modules/home/home.service.js';
import {
  INITIAL_CLINICS,
  INITIAL_DEPARTMENTS,
  INITIAL_SPECIALISTS,
} from '../../src/scripts/seedCatalog.js';
import { generateAccessToken } from '../../src/utils/jwt.js';
import { TEST_JWT_SECRET } from './inMemoryAuthRepo.js';

interface TestUserRecord {
  _id: string;
  name: string;
  email: string;
  phone: string | null;
  profileImage: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
  professionalApplicationStatus: DoctorApplicationStatus | 'not-submitted';
  isVerified: boolean;
  tokenVersion: number;
}

export function createStep04TestHarness(options?: { metricsProvider?: HomepageMetricsProvider }) {
  const users = new Map<string, TestUserRecord>();
  const departments = new Map<string, StoredDepartmentRecord>();
  const clinics = new Map<string, StoredClinicRecord>();
  const doctors: PublicCatalogDoctorSource[] = [];

  // Seed admin and patient actors
  const adminId = crypto.randomBytes(12).toString('hex');
  users.set(adminId, {
    _id: adminId,
    name: 'Catalog Admin',
    email: 'admin@caresync.health',
    phone: null,
    profileImage: null,
    role: 'admin',
    accountStatus: 'active',
    professionalApplicationStatus: 'not-submitted',
    isVerified: false,
    tokenVersion: 0,
  });
  const adminToken = generateAccessToken(
    { sub: adminId, role: 'admin', tokenVersion: 0 },
    { secret: TEST_JWT_SECRET },
  );

  const patientId = crypto.randomBytes(12).toString('hex');
  users.set(patientId, {
    _id: patientId,
    name: 'Catalog Patient',
    email: 'patient@caresync.health',
    phone: null,
    profileImage: null,
    role: 'patient',
    accountStatus: 'active',
    professionalApplicationStatus: 'not-submitted',
    isVerified: false,
    tokenVersion: 0,
  });
  const patientToken = generateAccessToken(
    { sub: patientId, role: 'patient', tokenVersion: 0 },
    { secret: TEST_JWT_SECRET },
  );

  // Seed departments from INITIAL_DEPARTMENTS + 1 inactive department
  const deptIdBySlug = new Map<string, string>();
  INITIAL_DEPARTMENTS.forEach((d, idx) => {
    const id = `dept-id-${idx + 1}`;
    const now = new Date(Date.now() - (20 - idx) * 1000);
    departments.set(id, {
      _id: id,
      ...d,
      createdAt: now,
      updatedAt: now,
    });
    deptIdBySlug.set(d.slug, id);
  });
  departments.set('dept-id-inactive', {
    _id: 'dept-id-inactive',
    name: 'Legacy Archive Dept',
    slug: 'legacy-archive-dept',
    description: 'Inactive archived specialty that must remain hidden publicly.',
    icon: 'stethoscope',
    isActive: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  // Seed clinics from INITIAL_CLINICS
  const clinicIdBySlug = new Map<string, string>();
  INITIAL_CLINICS.forEach((c, idx) => {
    const id = `clinic-id-${idx + 1}`;
    clinics.set(id, {
      _id: id,
      ...c,
      departmentSlugs: [...c.departmentSlugs],
      availableServices: [...c.availableServices],
      consultationModes: [...c.consultationModes],
    });
    clinicIdBySlug.set(c.slug, id);
  });

  // Seed active approved specialists
  INITIAL_SPECIALISTS.forEach((spec, idx) => {
    const userId = `doc-user-${idx + 1}`;
    const profileId = `doc-profile-${idx + 1}`;
    const userRecord: TestUserRecord = {
      _id: userId,
      name: spec.name,
      email: spec.email,
      phone: '+8801700000000',
      profileImage: null,
      role: 'operator',
      accountStatus: 'active',
      professionalApplicationStatus: 'approved',
      isVerified: spec.isVerified,
      tokenVersion: 0,
    };
    users.set(userId, userRecord);
    doctors.push({
      profile: {
        _id: profileId,
        userId,
        professionalTitle: spec.professionalTitle,
        departmentId: deptIdBySlug.get(spec.departmentSlug) ?? spec.departmentSlug,
        departmentName: spec.departmentName,
        specialization: spec.specialization,
        qualifications: [...spec.qualifications],
        experience: spec.experience,
        registrationNumber: spec.registrationNumber,
        biography: spec.biography,
        clinicalInterests: [...spec.medicalConditions],
        medicalConditions: [...spec.medicalConditions],
        languages: ['English', 'Bengali'],
        clinicId: clinicIdBySlug.get(spec.clinicSlug) ?? spec.clinicSlug,
        additionalClinicIds: [],
        clinicName: spec.clinicName,
        clinicAddress: spec.clinicAddress,
        city: spec.city,
        consultationFee: spec.consultationFee,
        feeVariesBySlot: false,
        consultationModes: [...spec.consultationModes],
        averageRating: spec.averageRating,
        totalReviews: spec.totalReviews,
        applicationStatus: 'approved',
        isVerified: spec.isVerified,
      },
      user: {
        _id: userId,
        name: userRecord.name,
        profileImage: userRecord.profileImage,
        role: userRecord.role,
        accountStatus: userRecord.accountStatus,
      },
    });
  });

  // Add an eligible 0-review doctor (must appear when minRating is omitted!)
  doctors.push({
    profile: {
      _id: 'doc-profile-new-cardio',
      userId: 'doc-user-new-cardio',
      professionalTitle: 'Associate Cardiologist',
      departmentId: deptIdBySlug.get('cardiology')!,
      departmentName: 'Cardiology',
      specialization: 'General Cardiology',
      qualifications: [{ degree: 'MBBS', institution: 'DMC', year: 2018 }],
      experience: 5,
      registrationNumber: 'BMDC-NEW-001',
      biography: 'Newly onboarded specialist accepting first patients.',
      medicalConditions: ['Hypertension'],
      clinicId: clinicIdBySlug.get('united-heart-vascular-care')!,
      clinicName: 'United Heart & Vascular Care',
      clinicAddress: 'Plot 15, Road 71, Gulshan-2, Dhaka 1212',
      city: 'Dhaka',
      consultationFee: 800,
      feeVariesBySlot: false,
      consultationModes: ['Online'],
      averageRating: null,
      totalReviews: 0,
      applicationStatus: 'approved',
      isVerified: false,
    },
    user: {
      _id: 'doc-user-new-cardio',
      name: 'Dr. New Specialist',
      profileImage: null,
      role: 'operator',
      accountStatus: 'active',
    },
  });

  // Add ineligible doctors that MUST NEVER leak publicly
  doctors.push(
    {
      profile: {
        _id: 'doc-profile-pending',
        userId: 'doc-user-pending',
        professionalTitle: 'Pending Cardiologist',
        departmentId: deptIdBySlug.get('cardiology')!,
        departmentName: 'Cardiology',
        specialization: 'Cardiology',
        qualifications: [{ degree: 'MBBS', institution: 'DMC', year: 2016 }],
        experience: 6,
        registrationNumber: 'BMDC-PEND-001',
        biography: 'Pending application.',
        medicalConditions: ['Hypertension'],
        clinicId: clinicIdBySlug.get('united-heart-vascular-care')!,
        city: 'Dhaka',
        consultationFee: 600,
        consultationModes: ['Online'],
        averageRating: 5.0,
        totalReviews: 10,
        applicationStatus: 'pending',
        isVerified: false,
      },
      user: {
        _id: 'doc-user-pending',
        name: 'Dr. Pending Hidden',
        profileImage: null,
        role: 'operator',
        accountStatus: 'active',
      },
    },
    {
      profile: {
        _id: 'doc-profile-suspended',
        userId: 'doc-user-suspended',
        professionalTitle: 'Suspended Cardiologist',
        departmentId: deptIdBySlug.get('cardiology')!,
        departmentName: 'Cardiology',
        specialization: 'Cardiology',
        qualifications: [{ degree: 'MBBS', institution: 'DMC', year: 2015 }],
        experience: 10,
        registrationNumber: 'BMDC-SUSP-001',
        biography: 'Suspended account.',
        medicalConditions: ['Chest Pain'],
        clinicId: clinicIdBySlug.get('united-heart-vascular-care')!,
        city: 'Rajshahi',
        consultationFee: 500,
        consultationModes: ['Online'],
        averageRating: 4.9,
        totalReviews: 50,
        applicationStatus: 'approved',
        isVerified: true,
      },
      user: {
        _id: 'doc-user-suspended',
        name: 'Dr. Suspended Hidden',
        profileImage: null,
        role: 'operator',
        accountStatus: 'suspended',
      },
    },
  );

  const authenticateMiddleware = createAuthenticateMiddleware({
    findUserById: async (userId) => {
      const found = users.get(userId);
      return found ? { ...found } : null;
    },
    getJwtSecret: () => TEST_JWT_SECRET,
    getCookieName: () => 'caresync_access',
  });

  const departmentRepo: DepartmentRepository = {
    async findAllDepartments() {
      return [...departments.values()].map((d) => ({ ...d }));
    },
    async findDepartmentById(id) {
      const found = departments.get(id);
      return found ? { ...found } : null;
    },
    async findConflictingDepartment({ name, slug, excludeId }) {
      for (const d of departments.values()) {
        if (excludeId && String(d._id) === excludeId) continue;
        if (name && d.name.toLowerCase() === name.trim().toLowerCase()) return { ...d };
        if (slug && d.slug.toLowerCase() === slug.trim().toLowerCase()) return { ...d };
      }
      return null;
    },
    async createDepartment(payload) {
      const id = crypto.randomBytes(12).toString('hex');
      const now = new Date();
      const created: StoredDepartmentRecord = {
        _id: id,
        name: payload.name.trim(),
        slug: payload.slug.trim().toLowerCase(),
        description: payload.description.trim(),
        icon: payload.icon,
        isActive: payload.isActive,
        createdAt: now,
        updatedAt: now,
      };
      departments.set(id, created);
      return { ...created };
    },
    async updateDepartment(id, payload) {
      const existing = departments.get(id);
      if (!existing) return null;
      if (payload.name !== undefined) existing.name = payload.name.trim();
      if (payload.slug !== undefined) existing.slug = payload.slug.trim().toLowerCase();
      if (payload.description !== undefined) existing.description = payload.description.trim();
      if (payload.icon !== undefined) existing.icon = payload.icon;
      if (payload.isActive !== undefined) existing.isActive = payload.isActive;
      existing.updatedAt = new Date();
      return { ...existing };
    },
    async deleteDepartment(id) {
      return departments.delete(id);
    },
    async countEligibleDoctorsByDepartmentKeys() {
      const counts = new Map<string, number>();
      for (const { profile, user } of doctors) {
        if (
          profile.applicationStatus === 'approved' &&
          user.role === 'operator' &&
          user.accountStatus === 'active'
        ) {
          const key = profile.departmentId.toLowerCase();
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
      return counts;
    },
    async countAnyDoctorsReferencingDepartment(dept) {
      const idStr = String(dept._id).toLowerCase();
      return doctors.filter(({ profile }) => {
        const key = profile.departmentId.toLowerCase();
        return (
          key === idStr ||
          key === dept.slug.toLowerCase() ||
          (profile.departmentName ?? '').toLowerCase() === dept.name.toLowerCase()
        );
      }).length;
    },
  };

  const clinicRepo: ClinicRepository = {
    async findActiveClinics() {
      return [...clinics.values()]
        .filter((c) => c.isActive)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((c) => ({ ...c }));
    },
    async findActiveClinicByIdOrSlug(idOrSlug) {
      const lower = idOrSlug.trim().toLowerCase();
      for (const clinic of clinics.values()) {
        if (!clinic.isActive) continue;
        if (String(clinic._id).toLowerCase() === lower || clinic.slug.toLowerCase() === lower) {
          return { ...clinic };
        }
      }
      return null;
    },
    async findActiveDepartments() {
      return [...departments.values()].filter((d) => d.isActive);
    },
    async countEligibleDoctorsByClinicKeys() {
      const counts = new Map<string, number>();
      for (const { profile, user } of doctors) {
        if (
          profile.applicationStatus !== 'approved' ||
          user.role !== 'operator' ||
          user.accountStatus !== 'active'
        ) {
          continue;
        }
        const keys = new Set<string>();
        if (profile.clinicId) keys.add(profile.clinicId.toLowerCase());
        for (const extra of profile.additionalClinicIds ?? []) {
          keys.add(extra.toLowerCase());
        }
        for (const k of keys) {
          counts.set(k, (counts.get(k) ?? 0) + 1);
        }
      }
      return counts;
    },
  };

  const doctorRepo: DoctorCatalogRepository = {
    async findEligibleDoctorSources() {
      return doctors.map((d) => ({ profile: { ...d.profile }, user: { ...d.user } }));
    },
    async findEligibleDoctorSourceById(doctorId) {
      const found = doctors.find((d) => String(d.profile._id) === doctorId);
      return found ? { profile: { ...found.profile }, user: { ...found.user } } : null;
    },
    async findActiveDepartments() {
      return [...departments.values()].filter((d) => d.isActive);
    },
    async findActiveClinics() {
      return [...clinics.values()].filter((c) => c.isActive);
    },
  };

  const app = createApp({
    isProduction: false,
    enableRateLimit: false,
    enableCsrfProtection: false,
    departmentRouterOptions: { serviceDeps: { repo: departmentRepo } },
    clinicRouterOptions: { serviceDeps: { repo: clinicRepo } },
    doctorRouterOptions: { serviceDeps: { repo: doctorRepo } },
    homeRouterOptions: {
      serviceDeps: {
        doctorServiceDeps: { repo: doctorRepo },
        departmentServiceDeps: { repo: departmentRepo },
        ...(options?.metricsProvider ? { metricsProvider: options.metricsProvider } : {}),
      },
    },
    adminRouterOptions: {
      authenticateMiddleware,
      departmentRouterOptions: { serviceDeps: { repo: departmentRepo } },
    },
  });

  return {
    app,
    adminToken,
    patientToken,
    deptIdBySlug,
    clinicIdBySlug,
    departments,
    clinics,
    doctors,
  };
}
