import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import type { AccountStatus, UserRole } from '../src/constants/app.constants.js';
import { createAuthenticateMiddleware } from '../src/middlewares/authenticate.js';
import type {
  DepartmentRepository,
  StoredDepartmentRecord,
} from '../src/modules/departments/department.service.js';
import type {
  DoctorCatalogRepository,
  PublicCatalogDoctorSource,
} from '../src/modules/doctors/doctor.service.js';
import { generateAccessToken } from '../src/utils/jwt.js';
import { TEST_JWT_SECRET } from './helpers/inMemoryAuthRepo.js';

interface TestActor {
  _id: string;
  name: string;
  email: string;
  profileImage: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
  professionalApplicationStatus: 'not-submitted' | 'pending' | 'approved' | 'rejected';
  isVerified: boolean;
  tokenVersion: number;
}

function createAiHarness(options: { useRealGeminiWithEmptyKey?: boolean } = {}) {
  const users = new Map<string, TestActor>();

  function addUser(name: string, email: string, role: UserRole) {
    const id = crypto.randomBytes(12).toString('hex');
    const user: TestActor = {
      _id: id,
      name,
      email,
      profileImage: null,
      role,
      accountStatus: 'active',
      professionalApplicationStatus: role === 'operator' ? 'approved' : 'not-submitted',
      isVerified: role === 'operator',
      tokenVersion: 0,
    };
    users.set(id, user);
    const token = generateAccessToken(
      { sub: id, role, tokenVersion: 0 },
      { secret: TEST_JWT_SECRET },
    );
    return { user, token };
  }

  const patient = addUser('Nusrat Jahan', 'nusrat@test.com', 'patient');
  const operator = addUser('Dr. Arif', 'arif@test.com', 'operator');

  const departments: StoredDepartmentRecord[] = [
    {
      _id: 'dept-derm',
      name: 'Dermatology',
      slug: 'dermatology',
      description: 'Skin, hair, and nail conditions.',
      icon: 'sparkles',
      isActive: true,
    },
    {
      _id: 'dept-cardio',
      name: 'Cardiology',
      slug: 'cardiology',
      description: 'Heart and vascular care.',
      icon: 'heart',
      isActive: true,
    },
  ];

  const doctorSources: PublicCatalogDoctorSource[] = [
    {
      profile: {
        _id: 'doc-derm-verified',
        userId: 'u-doc-1',
        professionalTitle: 'Consultant Dermatologist',
        departmentId: 'dept-derm',
        departmentName: 'Dermatology',
        specialization: 'Clinical Dermatology',
        qualifications: [{ degree: 'MBBS', institution: 'DMC', year: 2014 }],
        experience: 10,
        registrationNumber: 'BMDC-11111',
        biography: 'Specialist in dermatology.',
        medicalConditions: ['Eczema', 'Skin Rash'],
        city: 'Dhaka',
        consultationFee: 1100,
        consultationModes: ['Online', 'In-Person'],
        averageRating: 4.9,
        totalReviews: 12,
        applicationStatus: 'approved',
        isVerified: true,
      },
      user: {
        _id: 'u-doc-1',
        name: 'Dr. Tasnim Akter',
        profileImage: null,
        role: 'operator',
        accountStatus: 'active',
      },
    },
    {
      profile: {
        _id: 'doc-derm-unverified',
        userId: 'u-doc-2',
        professionalTitle: 'Dermatologist',
        departmentId: 'dept-derm',
        departmentName: 'Dermatology',
        specialization: 'Dermatology',
        qualifications: [{ degree: 'MBBS', institution: 'SSMC', year: 2018 }],
        experience: 5,
        registrationNumber: 'BMDC-22222',
        biography: 'Unverified badge doctor.',
        medicalConditions: ['Acne'],
        city: 'Dhaka',
        consultationFee: 900,
        consultationModes: ['Online'],
        averageRating: 4.5,
        totalReviews: 3,
        applicationStatus: 'approved',
        isVerified: false,
      },
      user: {
        _id: 'u-doc-2',
        name: 'Dr. Unverified Badge',
        profileImage: null,
        role: 'operator',
        accountStatus: 'active',
      },
    },
  ];

  const departmentRepo: DepartmentRepository = {
    async findAllDepartments() {
      return departments;
    },
    async findDepartmentById(id) {
      return departments.find((d) => String(d._id) === id) ?? null;
    },
    async findConflictingDepartment() {
      return null;
    },
    async createDepartment() {
      throw new Error('Not needed in AI test');
    },
    async updateDepartment() {
      throw new Error('Not needed in AI test');
    },
    async deleteDepartment() {
      return false;
    },
    async countEligibleDoctorsByDepartmentKeys() {
      return new Map([['dermatology', 2]]);
    },
    async countAnyDoctorsReferencingDepartment() {
      return 0;
    },
  };

  const doctorRepo: DoctorCatalogRepository = {
    async findEligibleDoctorSources() {
      return doctorSources;
    },
    async findEligibleDoctorSourceById(doctorId) {
      return doctorSources.find((d) => String(d.profile._id) === doctorId) ?? null;
    },
    async findActiveDepartments() {
      return departments;
    },
    async findActiveClinics() {
      return [];
    },
  };

  const generateGuidanceMock = vi.fn(async () => ({
    reply:
      'A mild localized rash lasting a few days can stem from contact irritation or mild eczema. A dermatologist can evaluate it safely.',
    urgency: 'routine' as const,
    safetyGuidance: null,
    suggestedDepartmentSlug: 'dermatology',
    departmentReason: 'Dermatologists specialize in skin rashes and dermatological symptoms.',
    followUpQuestions: [
      'Is the rash itchy or spreading?',
      'Have you started any new skin products?',
    ],
  }));

  const authenticateMiddleware = createAuthenticateMiddleware({
    findUserById: async (userId) => {
      const found = users.get(userId);
      return found ? { ...found } : null;
    },
    getJwtSecret: () => TEST_JWT_SECRET,
    getCookieName: () => 'caresync_access',
  });

  const app = createApp({
    isProduction: false,
    enableRateLimit: false,
    enableCsrfProtection: false,
    aiRouterOptions: {
      authenticateMiddleware,
      enableRateLimit: false,
      serviceDeps: {
        departmentServiceDeps: { repo: departmentRepo },
        doctorServiceDeps: { repo: doctorRepo },
        getGeminiConfig: () => ({
          apiKey: options.useRealGeminiWithEmptyKey ? '' : 'test-server-only-key',
          model: 'gemini-2.5-flash',
        }),
        ...(options.useRealGeminiWithEmptyKey ? {} : { generateGuidance: generateGuidanceMock }),
      },
    },
  });

  return { app, patient, operator, generateGuidanceMock };
}

describe('Google Gemini AI Health Assistant (POST /api/ai/chat)', () => {
  it('enforces patient-only authentication and authorization', async () => {
    const harness = createAiHarness();

    const unauth = await request(harness.app)
      .post('/api/ai/chat')
      .send({ message: 'I have a mild cough.' });
    expect(unauth.status).toBe(401);

    const operatorReq = await request(harness.app)
      .post('/api/ai/chat')
      .set('Cookie', [`caresync_access=${harness.operator.token}`])
      .send({ message: 'I have a mild cough.' });
    expect(operatorReq.status).toBe(403);
  });

  it('triggers deterministic emergency red-flag override without calling Gemini or returning routine bookings', async () => {
    const harness = createAiHarness();

    const res = await request(harness.app)
      .post('/api/ai/chat')
      .set('Cookie', [`caresync_access=${harness.patient.token}`])
      .send({ message: 'I suddenly have severe chest pain and shortness of breath.' });

    expect(res.status).toBe(200);
    expect(harness.generateGuidanceMock).not.toHaveBeenCalled();
    expect(res.body.data).toMatchObject({
      urgency: 'emergency',
      isEmergency: true,
      recommendedDepartment: null,
      recommendedDoctors: [],
    });
    expect(res.body.data.safetyGuidance).toContain('999');
    expect(res.body.data.safetyGuidance).toContain('16263');
    expect(res.body.data.disclaimer).toContain('does not replace professional medical diagnosis');
  });

  it('grounds department and verified doctor recommendations strictly against database records', async () => {
    const harness = createAiHarness();

    const res = await request(harness.app)
      .post('/api/ai/chat')
      .set('Cookie', [`caresync_access=${harness.patient.token}`])
      .send({
        message: 'I noticed a mild red rash on my forearm for three days.',
        language: 'en',
      });

    expect(res.status).toBe(200);
    expect(harness.generateGuidanceMock).toHaveBeenCalledTimes(1);
    expect(res.body.data.urgency).toBe('routine');
    expect(res.body.data.isEmergency).toBe(false);
    expect(res.body.data.recommendedDepartment).toMatchObject({
      id: 'dept-derm',
      slug: 'dermatology',
      name: 'Dermatology',
    });
    // Only the verified dermatologist should be recommended
    expect(res.body.data.recommendedDoctors).toHaveLength(1);
    expect(res.body.data.recommendedDoctors[0].id).toBe('doc-derm-verified');
    expect(res.body.data.followUpQuestions).toHaveLength(2);
  });

  it('drops hallucinated department slugs that do not exist in the active catalog', async () => {
    const harness = createAiHarness();
    harness.generateGuidanceMock.mockResolvedValueOnce({
      reply: 'Consider speaking with a general physician.',
      urgency: 'routine',
      safetyGuidance: null,
      suggestedDepartmentSlug: 'non-existent-specialty',
      departmentReason: 'Imaginary specialty',
      followUpQuestions: [],
    });

    const res = await request(harness.app)
      .post('/api/ai/chat')
      .set('Cookie', [`caresync_access=${harness.patient.token}`])
      .send({ message: 'I feel slightly fatigued lately.' });

    expect(res.status).toBe(200);
    expect(res.body.data.recommendedDepartment).toBeNull();
    expect(res.body.data.recommendedDoctors).toEqual([]);
  });

  it('returns 503 SERVICE_UNAVAILABLE when GEMINI_API_KEY is not configured for non-emergency prompts', async () => {
    const harness = createAiHarness({ useRealGeminiWithEmptyKey: true });

    const res = await request(harness.app)
      .post('/api/ai/chat')
      .set('Cookie', [`caresync_access=${harness.patient.token}`])
      .send({ message: 'I have a mild headache since morning.' });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('SERVICE_UNAVAILABLE');
  });
});
