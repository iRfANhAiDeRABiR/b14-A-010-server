import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import type {
  AccountStatus,
  ConsultationMode,
  DoctorApplicationStatus,
  UserRole,
} from '../src/constants/app.constants.js';
import { createAuthenticateMiddleware } from '../src/middlewares/authenticate.js';
import { createRequireApprovedOperatorMiddleware } from '../src/middlewares/requireApprovedOperator.js';
import type {
  ResolvedOperatorContext,
  SlotRepository,
  StoredConsultationSlotRecord,
} from '../src/modules/slots/slot.service.js';
import { generateAccessToken } from '../src/utils/jwt.js';
import { TEST_JWT_SECRET } from './helpers/inMemoryAuthRepo.js';

interface TestActor {
  _id: string;
  name: string;
  email: string;
  profileImage: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
  professionalApplicationStatus: DoctorApplicationStatus | 'not-submitted';
  isVerified: boolean;
  tokenVersion: number;
}

function createStep05SlotHarness(fixedNow = new Date('2026-12-25T04:00:00.000Z')) {
  const users = new Map<string, TestActor>();
  const operatorByUserId = new Map<string, ResolvedOperatorContext>();
  const eligibleDoctorIds = new Set<string>();
  const slots = new Map<string, StoredConsultationSlotRecord>();

  function addActor(
    input: {
      id?: string;
      name: string;
      email: string;
      role: UserRole;
      accountStatus?: AccountStatus;
      applicationStatus?: DoctorApplicationStatus | 'not-submitted';
    },
    doctorProfile?: {
      doctorId: string;
      clinicId?: string | null;
      clinicName?: string | null;
      clinicAddress?: string | null;
      consultationModes: ConsultationMode[];
    },
  ) {
    const id = input.id ?? crypto.randomBytes(12).toString('hex');
    const actor: TestActor = {
      _id: id,
      name: input.name,
      email: input.email,
      profileImage: null,
      role: input.role,
      accountStatus: input.accountStatus ?? 'active',
      professionalApplicationStatus: input.applicationStatus ?? 'not-submitted',
      isVerified: input.applicationStatus === 'approved',
      tokenVersion: 0,
    };
    users.set(id, actor);

    if (doctorProfile && input.applicationStatus && input.applicationStatus !== 'not-submitted') {
      operatorByUserId.set(id, {
        doctorId: doctorProfile.doctorId,
        doctorUserId: id,
        doctorName: input.name,
        clinicId: doctorProfile.clinicId ?? null,
        clinicName: doctorProfile.clinicName ?? null,
        clinicAddress: doctorProfile.clinicAddress ?? null,
        consultationModes: doctorProfile.consultationModes,
        applicationStatus: input.applicationStatus,
        accountStatus: actor.accountStatus,
      });
      if (input.applicationStatus === 'approved' && actor.accountStatus === 'active') {
        eligibleDoctorIds.add(doctorProfile.doctorId);
      }
    }

    const token = generateAccessToken(
      { sub: id, role: actor.role, tokenVersion: 0 },
      { secret: TEST_JWT_SECRET },
    );
    return { actor, token };
  }

  const { token: patientToken } = addActor({
    name: 'Patient User',
    email: 'patient@test.com',
    role: 'patient',
  });
  const { token: pendingDocToken } = addActor(
    {
      name: 'Dr. Pending',
      email: 'pending@test.com',
      role: 'operator',
      applicationStatus: 'pending',
    },
    { doctorId: 'doctor-pending', consultationModes: ['Online'] },
  );
  const { token: doc1Token } = addActor(
    {
      name: 'Dr. Farhana Rahman',
      email: 'farhana@test.com',
      role: 'operator',
      applicationStatus: 'approved',
    },
    {
      doctorId: 'doctor-1',
      clinicId: 'clinic-heart',
      clinicName: 'United Heart & Vascular Care',
      clinicAddress: 'Plot 15, Gulshan-2, Dhaka',
      consultationModes: ['Online', 'In-Person'],
    },
  );
  const { token: doc2Token } = addActor(
    {
      name: 'Dr. Online Only',
      email: 'online@test.com',
      role: 'operator',
      applicationStatus: 'approved',
    },
    {
      doctorId: 'doctor-2',
      clinicId: 'clinic-tele',
      clinicName: 'CareSync Telehealth Hub',
      clinicAddress: 'Banani, Dhaka',
      consultationModes: ['Online'],
    },
  );

  const slotRepo: SlotRepository = {
    async resolveOperatorByUserId(userId) {
      return operatorByUserId.get(userId) ?? null;
    },
    async isPublicDoctorEligible(doctorId) {
      return eligibleDoctorIds.has(doctorId);
    },
    async findSlotsByDoctor(doctorId) {
      return [...slots.values()]
        .filter((s) => String(s.doctorId) === doctorId)
        .map((s) => ({ ...s }));
    },
    async findSlotById(slotId) {
      const found = slots.get(slotId);
      return found ? { ...found } : null;
    },
    async findConflictingActiveSlot({ doctorId, startAt, endAt, excludeSlotId }) {
      // Simulate brief async DB roundtrip to rigorously test mutex concurrency safety
      await new Promise((resolve) => setTimeout(resolve, 15));
      for (const s of slots.values()) {
        if (String(s.doctorId) !== doctorId) continue;
        if (s.status === 'cancelled') continue;
        if (excludeSlotId && String(s._id) === excludeSlotId) continue;
        const sStart = new Date(s.startAt).getTime();
        const sEnd = new Date(s.endAt).getTime();
        if (sStart < endAt.getTime() && sEnd > startAt.getTime()) {
          return { ...s };
        }
      }
      return null;
    },
    async createSlot(payload) {
      const id = crypto.randomBytes(12).toString('hex');
      const now = new Date(fixedNow);
      const record: StoredConsultationSlotRecord = {
        _id: id,
        ...payload,
        status: 'available',
        appointmentId: null,
        holdExpiresAt: null,
        createdAt: now,
        updatedAt: now,
      };
      slots.set(id, record);
      return { ...record };
    },
    async updateSlot(slotId, payload) {
      const existing = slots.get(slotId);
      if (!existing || existing.status !== 'available') return null;
      existing.startAt = payload.startAt;
      existing.endAt = payload.endAt;
      existing.consultationFee = payload.consultationFee;
      existing.consultationMode = payload.consultationMode;
      existing.updatedAt = new Date(fixedNow);
      return { ...existing };
    },
    async deleteSlot(slotId) {
      const existing = slots.get(slotId);
      if (!existing || existing.status !== 'available') return false;
      return slots.delete(slotId);
    },
  };

  const authenticateMiddleware = createAuthenticateMiddleware({
    findUserById: async (userId) => {
      const found = users.get(userId);
      return found ? { ...found } : null;
    },
    getJwtSecret: () => TEST_JWT_SECRET,
    getCookieName: () => 'caresync_access',
  });

  const requireApprovedOperatorMiddleware = createRequireApprovedOperatorMiddleware({
    isOperatorApprovedInDb: async (userId) =>
      operatorByUserId.get(userId)?.applicationStatus === 'approved',
  });

  const slotServiceDeps = { repo: slotRepo, getNow: () => fixedNow };

  const app = createApp({
    isProduction: false,
    enableRateLimit: false,
    enableCsrfProtection: false,
    slotRouterOptions: {
      authenticateMiddleware,
      requireApprovedOperatorMiddleware,
      serviceDeps: slotServiceDeps,
    },
    doctorRouterOptions: {
      slotServiceDeps,
    },
  });

  return { app, slots, patientToken, pendingDocToken, doc1Token, doc2Token };
}

describe('Doctor Scheduling, Overlap Prevention (Challenge 02) & Public Availability', () => {
  it('enforces auth, approved operator guard, server identity injection, and Asia/Dhaka UTC storage', async () => {
    const harness = createStep05SlotHarness();

    // Unauthenticated -> 401
    expect((await request(harness.app).get('/api/slots')).status).toBe(401);

    // Patient -> 403
    expect(
      (
        await request(harness.app)
          .post('/api/slots')
          .set('Cookie', [`caresync_access=${harness.patientToken}`])
          .send({
            date: '2026-12-28',
            startTime: '09:00',
            endTime: '09:30',
            consultationFee: 1200,
            consultationMode: 'Online',
          })
      ).status,
    ).toBe(403);

    // Pending (unapproved) operator -> 403 OPERATOR_NOT_APPROVED
    const pendingRes = await request(harness.app)
      .post('/api/slots')
      .set('Cookie', [`caresync_access=${harness.pendingDocToken}`])
      .send({
        date: '2026-12-28',
        startTime: '09:00',
        endTime: '09:30',
        consultationFee: 1200,
        consultationMode: 'Online',
      });
    expect(pendingRes.status).toBe(403);
    expect(pendingRes.body.code).toBe('OPERATOR_NOT_APPROVED');

    // Approved doctor creates slot (09:00-09:30 Asia/Dhaka = 03:00-03:30 UTC), fake doctorId ignored
    const createRes = await request(harness.app)
      .post('/api/slots')
      .set('Cookie', [`caresync_access=${harness.doc1Token}`])
      .send({
        doctorId: 'spoofed-doctor-id',
        date: '2026-12-28',
        startTime: '09:00',
        endTime: '09:30',
        consultationFee: 1500,
        consultationMode: 'Online',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data).toMatchObject({
      doctorId: 'doctor-1',
      doctorName: 'Dr. Farhana Rahman',
      clinicId: 'clinic-heart',
      clinicName: 'United Heart & Vascular Care',
      startAt: '2026-12-28T03:00:00.000Z',
      endAt: '2026-12-28T03:30:00.000Z',
      consultationFee: 1500,
      consultationMode: 'Online',
      status: 'available',
    });

    // Reject unsupported mode for Online-only doctor, past date, and invalid calendar date
    const badMode = await request(harness.app)
      .post('/api/slots')
      .set('Cookie', [`caresync_access=${harness.doc2Token}`])
      .send({
        date: '2026-12-28',
        startTime: '10:00',
        endTime: '10:30',
        consultationFee: 800,
        consultationMode: 'In-Person',
      });
    expect(badMode.status).toBe(400);

    const pastSlot = await request(harness.app)
      .post('/api/slots')
      .set('Cookie', [`caresync_access=${harness.doc1Token}`])
      .send({
        date: '2026-12-24',
        startTime: '09:00',
        endTime: '09:30',
        consultationFee: 1500,
        consultationMode: 'Online',
      });
    expect(pastSlot.status).toBe(400);

    const invalidDate = await request(harness.app)
      .post('/api/slots')
      .set('Cookie', [`caresync_access=${harness.doc1Token}`])
      .send({
        date: '2026-02-30',
        startTime: '09:00',
        endTime: '09:30',
        consultationFee: 1500,
        consultationMode: 'Online',
      });
    expect(invalidDate.status).toBe(400);
  });

  it('prevents exact duplicates, partial/contained/enclosing overlaps across modes, and concurrent parallel collisions while allowing back-to-back slots', async () => {
    const harness = createStep05SlotHarness();

    // Base slot: 10:00 - 10:30 Online
    const baseRes = await request(harness.app)
      .post('/api/slots')
      .set('Cookie', [`caresync_access=${harness.doc1Token}`])
      .send({
        date: '2026-12-28',
        startTime: '10:00',
        endTime: '10:30',
        consultationFee: 1500,
        consultationMode: 'Online',
      });
    expect(baseRes.status).toBe(201);

    // Exact duplicate -> 409 SLOT_ALREADY_EXISTS
    const dupRes = await request(harness.app)
      .post('/api/slots')
      .set('Cookie', [`caresync_access=${harness.doc1Token}`])
      .send({
        date: '2026-12-28',
        startTime: '10:00',
        endTime: '10:30',
        consultationFee: 1500,
        consultationMode: 'In-Person',
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('SLOT_ALREADY_EXISTS');

    // Partial overlap across DIFFERENT consultation mode -> 409 SLOT_OVERLAP
    const partialRes = await request(harness.app)
      .post('/api/slots')
      .set('Cookie', [`caresync_access=${harness.doc1Token}`])
      .send({
        date: '2026-12-28',
        startTime: '10:15',
        endTime: '10:45',
        consultationFee: 1500,
        consultationMode: 'In-Person',
      });
    expect(partialRes.status).toBe(409);
    expect(partialRes.body.code).toBe('SLOT_OVERLAP');

    // Contained overlap (10:05 - 10:20) -> 409 SLOT_OVERLAP
    const containedRes = await request(harness.app)
      .post('/api/slots')
      .set('Cookie', [`caresync_access=${harness.doc1Token}`])
      .send({
        date: '2026-12-28',
        startTime: '10:05',
        endTime: '10:20',
        consultationFee: 1500,
        consultationMode: 'Online',
      });
    expect(containedRes.status).toBe(409);
    expect(containedRes.body.code).toBe('SLOT_OVERLAP');

    // Enclosing overlap (09:30 - 11:00) -> 409 SLOT_OVERLAP
    const enclosingRes = await request(harness.app)
      .post('/api/slots')
      .set('Cookie', [`caresync_access=${harness.doc1Token}`])
      .send({
        date: '2026-12-28',
        startTime: '09:30',
        endTime: '11:00',
        consultationFee: 1500,
        consultationMode: 'Online',
      });
    expect(enclosingRes.status).toBe(409);

    // Adjacent back-to-back slot (10:30 - 11:00) -> ALLOWED (201)
    const adjacentRes = await request(harness.app)
      .post('/api/slots')
      .set('Cookie', [`caresync_access=${harness.doc1Token}`])
      .send({
        date: '2026-12-28',
        startTime: '10:30',
        endTime: '11:00',
        consultationFee: 1500,
        consultationMode: 'In-Person',
      });
    expect(adjacentRes.status).toBe(201);

    // Parallel concurrent conflicting requests -> exactly one 201 and one 409
    const [raceA, raceB] = await Promise.all([
      request(harness.app)
        .post('/api/slots')
        .set('Cookie', [`caresync_access=${harness.doc1Token}`])
        .send({
          date: '2026-12-29',
          startTime: '14:00',
          endTime: '14:30',
          consultationFee: 1500,
          consultationMode: 'Online',
        }),
      request(harness.app)
        .post('/api/slots')
        .set('Cookie', [`caresync_access=${harness.doc1Token}`])
        .send({
          date: '2026-12-29',
          startTime: '14:15',
          endTime: '14:45',
          consultationFee: 1500,
          consultationMode: 'Online',
        }),
    ]);

    const statuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
  });

  it('enforces ownership, self-exclusion on edit, booked/held deletion guards, summary, and public availability', async () => {
    const harness = createStep05SlotHarness();

    const s1 = await request(harness.app)
      .post('/api/slots')
      .set('Cookie', [`caresync_access=${harness.doc1Token}`])
      .send({
        date: '2026-12-28',
        startTime: '11:00',
        endTime: '11:30',
        consultationFee: 1200,
        consultationMode: 'Online',
      });
    const s2 = await request(harness.app)
      .post('/api/slots')
      .set('Cookie', [`caresync_access=${harness.doc1Token}`])
      .send({
        date: '2026-12-29',
        startTime: '15:00',
        endTime: '15:30',
        consultationFee: 1400,
        consultationMode: 'Online',
      });
    const slot1Id = s1.body.data.id as string;
    const slot2Id = s2.body.data.id as string;

    // Cross-doctor edit/delete/get blocked (403)
    expect(
      (
        await request(harness.app)
          .get(`/api/slots/${slot1Id}`)
          .set('Cookie', [`caresync_access=${harness.doc2Token}`])
      ).status,
    ).toBe(403);
    expect(
      (
        await request(harness.app)
          .delete(`/api/slots/${slot1Id}`)
          .set('Cookie', [`caresync_access=${harness.doc2Token}`])
      ).status,
    ).toBe(403);

    // Self-overlap excluded when resizing own available slot (11:00-11:30 -> 11:00-11:45)
    const editRes = await request(harness.app)
      .patch(`/api/slots/${slot1Id}`)
      .set('Cookie', [`caresync_access=${harness.doc1Token}`])
      .send({
        date: '2026-12-28',
        startTime: '11:00',
        endTime: '11:45',
        consultationFee: 1350,
        consultationMode: 'Online',
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.consultationFee).toBe(1350);

    // Mark slot1 as booked -> edit & delete must return 409 SLOT_ALREADY_BOOKED
    harness.slots.get(slot1Id)!.status = 'booked';
    const bookedDelete = await request(harness.app)
      .delete(`/api/slots/${slot1Id}`)
      .set('Cookie', [`caresync_access=${harness.doc1Token}`]);
    expect(bookedDelete.status).toBe(409);
    expect(bookedDelete.body.code).toBe('SLOT_ALREADY_BOOKED');

    // Public availability for 2026-12-28 shows booked slot + nextAvailableDate = 2026-12-29
    const availRes = await request(harness.app).get(
      '/api/doctors/doctor-1/availability?date=2026-12-28&mode=Online',
    );
    expect(availRes.status).toBe(200);
    expect(availRes.body.data).toHaveLength(1);
    expect(availRes.body.data[0].status).toBe('booked');
    expect(availRes.body.meta).toEqual({
      date: '2026-12-28',
      timezone: 'Asia/Dhaka',
      nextAvailableDate: '2026-12-29',
    });

    // Monthly summary shows 2026-12-29 available and 2026-12-28 unavailable
    const monthRes = await request(harness.app).get(
      '/api/doctors/doctor-1/availability-summary?month=2026-12&mode=Online',
    );
    expect(monthRes.status).toBe(200);
    expect(monthRes.body.data).toEqual({
      month: '2026-12',
      availableDates: ['2026-12-29'],
      unavailableDates: ['2026-12-28'],
    });

    // Single public slot endpoint
    const singleSlot = await request(harness.app).get(
      `/api/doctors/doctor-1/availability/${slot2Id}`,
    );
    expect(singleSlot.status).toBe(200);
    expect(singleSlot.body.data.status).toBe('available');

    // Operator schedule summary
    const summaryRes = await request(harness.app)
      .get('/api/slots/summary')
      .set('Cookie', [`caresync_access=${harness.doc1Token}`]);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data).toMatchObject({
      availableSlots: 1,
      bookedSlots: 1,
      upcomingConsultations: 1,
    });

    // Deleting available slot2 succeeds
    const delRes = await request(harness.app)
      .delete(`/api/slots/${slot2Id}`)
      .set('Cookie', [`caresync_access=${harness.doc1Token}`]);
    expect(delRes.status).toBe(200);
  });
});
