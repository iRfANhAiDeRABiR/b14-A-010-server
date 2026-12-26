import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import type { AccountStatus, SlotStatus, UserRole } from '../src/constants/app.constants.js';
import { createAuthenticateMiddleware } from '../src/middlewares/authenticate.js';
import type {
  AppointmentRepository,
  BookingSlotCandidate,
  PatientSnapshot,
  StoredAppointmentRecord,
} from '../src/modules/appointments/appointment.service.js';
import { generateAccessToken } from '../src/utils/jwt.js';
import { TEST_JWT_SECRET } from './helpers/inMemoryAuthRepo.js';

interface TestUser {
  _id: string;
  name: string;
  email: string;
  phone: string | null;
  profileImage: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
  professionalApplicationStatus: 'not-submitted' | 'pending' | 'approved' | 'rejected';
  isVerified: boolean;
  tokenVersion: number;
}

function createAppointmentTestHarness(initialNow = new Date('2026-12-27T04:00:00.000Z')) {
  let currentNow = new Date(initialNow);
  const users = new Map<string, TestUser>();
  const slots = new Map<string, BookingSlotCandidate>();
  const appointments = new Map<string, StoredAppointmentRecord>();

  function addUser(input: { name: string; email: string; role: UserRole; id?: string }) {
    const id = input.id ?? crypto.randomBytes(12).toString('hex');
    const user: TestUser = {
      _id: id,
      name: input.name,
      email: input.email,
      phone: '+8801711111111',
      profileImage: null,
      role: input.role,
      accountStatus: 'active',
      professionalApplicationStatus: input.role === 'operator' ? 'approved' : 'not-submitted',
      isVerified: input.role === 'operator',
      tokenVersion: 0,
    };
    users.set(id, user);
    const token = generateAccessToken(
      { sub: id, role: user.role, tokenVersion: 0 },
      { secret: TEST_JWT_SECRET },
    );
    return { user, token };
  }

  const p1 = addUser({ name: 'Patient One', email: 'p1@test.com', role: 'patient' });
  const p2 = addUser({ name: 'Patient Two', email: 'p2@test.com', role: 'patient' });
  const doc = addUser({ name: 'Dr. Ayesha Rahman', email: 'doc@test.com', role: 'operator' });
  const admin = addUser({ name: 'Admin User', email: 'admin@test.com', role: 'admin' });

  function addSlot(input: {
    id: string;
    startAt: Date;
    endAt: Date;
    fee?: number;
    mode?: 'Online' | 'In-Person';
    status?: SlotStatus;
  }) {
    const slot: BookingSlotCandidate = {
      id: input.id,
      doctorId: 'doctor-profile-1',
      doctorUserId: doc.user._id,
      doctorName: doc.user.name,
      departmentId: 'dept-cardiology',
      departmentName: 'Cardiology',
      departmentSlug: 'cardiology',
      doctorProfileImage: null,
      doctorQualifications: ['MBBS', 'FCPS'],
      doctorRegistrationNumber: 'BMDC-A-54821',
      doctorIsVerified: true,
      doctorIsEligible: true,
      clinicId: 'clinic-1',
      clinicName: 'United Heart Care',
      clinicCity: 'Dhaka',
      clinicAddress: 'Gulshan-2, Dhaka',
      consultationMode: input.mode ?? 'Online',
      consultationFee: input.fee ?? 1200,
      startAt: input.startAt,
      endAt: input.endAt,
      status: input.status ?? 'available',
      appointmentId: null,
      holdExpiresAt: null,
    };
    slots.set(input.id, slot);
    return slot;
  }

  addSlot({
    id: 'slot-1',
    startAt: new Date('2026-12-27T05:00:00.000Z'),
    endAt: new Date('2026-12-27T05:30:00.000Z'),
  });
  addSlot({
    id: 'slot-2',
    startAt: new Date('2026-12-27T06:00:00.000Z'),
    endAt: new Date('2026-12-27T06:30:00.000Z'),
  });

  const repo: AppointmentRepository = {
    async findPatientById(patientId) {
      const u = users.get(patientId);
      if (!u) return null;
      return {
        id: u._id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        profileImage: u.profileImage,
      } satisfies PatientSnapshot;
    },
    async findBookingSlotCandidate(slotId) {
      const s = slots.get(slotId);
      return s ? { ...s } : null;
    },
    async findByPatientAndIdempotencyKey(patientId, idempotencyKey) {
      for (const apt of appointments.values()) {
        if (String(apt.patientId) === patientId && apt.idempotencyKey === idempotencyKey) {
          return { ...apt };
        }
      }
      return null;
    },
    async findOverlappingActiveAppointment({ doctorId, startAt, endAt, now }) {
      for (const apt of appointments.values()) {
        if (String(apt.doctorId) !== doctorId) continue;
        const aStart = new Date(apt.startAt).getTime();
        const aEnd = new Date(apt.endAt).getTime();
        if (!(aStart < endAt.getTime() && aEnd > startAt.getTime())) continue;
        if (apt.appointmentStatus === 'Confirmed') return { ...apt };
        if (
          apt.appointmentStatus === 'Pending' &&
          (apt.paymentProcessing ||
            (apt.reservationExpiresAt &&
              new Date(apt.reservationExpiresAt).getTime() > now.getTime()))
        ) {
          return { ...apt };
        }
      }
      return null;
    },
    async expireStaleReservationsForSlot(slotId, now) {
      for (const apt of appointments.values()) {
        if (
          String(apt.slotId) === slotId &&
          apt.appointmentStatus === 'Pending' &&
          apt.paymentStatus === 'Unpaid' &&
          !apt.paymentProcessing &&
          apt.reservationExpiresAt &&
          new Date(apt.reservationExpiresAt).getTime() <= now.getTime()
        ) {
          apt.appointmentStatus = 'Cancelled';
          apt.cancelledAt = now;
          const slot = slots.get(slotId);
          if (slot && slot.status === 'held' && slot.appointmentId === String(apt._id)) {
            slot.status = 'available';
            slot.appointmentId = null;
            slot.holdExpiresAt = null;
          }
        }
      }
    },
    async atomicallyHoldSlotAndCreateAppointment({ slotId, holdExpiresAt, now, appointment }) {
      await new Promise((resolve) => setTimeout(resolve, 15));
      const slot = slots.get(slotId);
      if (!slot) return null;
      const canReserve =
        slot.status === 'available' ||
        (slot.status === 'held' &&
          slot.holdExpiresAt !== null &&
          slot.holdExpiresAt.getTime() <= now.getTime());
      if (!canReserve) return null;

      const id = crypto.randomBytes(12).toString('hex');
      slot.status = 'held';
      slot.holdExpiresAt = holdExpiresAt;
      slot.appointmentId = id;

      const created: StoredAppointmentRecord = {
        ...appointment,
        _id: id,
        createdAt: new Date(now),
        updatedAt: new Date(now),
      };
      appointments.set(id, created);
      return { ...created };
    },
    async findAppointmentsByPatient(patientId) {
      return [...appointments.values()]
        .filter((a) => String(a.patientId) === patientId)
        .map((a) => ({ ...a }));
    },
    async findAllAppointments() {
      return [...appointments.values()].map((a) => ({ ...a }));
    },
    async findAppointmentById(appointmentId) {
      const found = appointments.get(appointmentId);
      return found ? { ...found } : null;
    },
    async cancelPendingAppointmentAndReleaseSlot({ appointmentId, slotId, cancelledAt }) {
      const apt = appointments.get(appointmentId);
      if (
        !apt ||
        apt.appointmentStatus !== 'Pending' ||
        apt.paymentStatus !== 'Unpaid' ||
        apt.paymentProcessing ||
        apt.consultationProgress !== 'Pending'
      ) {
        return null;
      }
      apt.appointmentStatus = 'Cancelled';
      apt.cancelledAt = cancelledAt;
      apt.version += 1;

      const slot = slots.get(slotId);
      if (slot && slot.appointmentId === appointmentId) {
        slot.status = 'available';
        slot.appointmentId = null;
        slot.holdExpiresAt = null;
      }
      return { ...apt };
    },
    async expireAppointmentIfStale(appointmentId, now) {
      const apt = appointments.get(appointmentId);
      if (
        !apt ||
        apt.appointmentStatus !== 'Pending' ||
        apt.paymentStatus !== 'Unpaid' ||
        apt.paymentProcessing ||
        !apt.reservationExpiresAt ||
        new Date(apt.reservationExpiresAt).getTime() > now.getTime()
      ) {
        return null;
      }
      apt.appointmentStatus = 'Cancelled';
      apt.cancelledAt = now;
      apt.version += 1;
      const slot = slots.get(String(apt.slotId));
      if (slot && slot.status === 'held' && slot.appointmentId === appointmentId) {
        slot.status = 'available';
        slot.appointmentId = null;
        slot.holdExpiresAt = null;
      }
      return { ...apt };
    },
  };

  const authenticateMiddleware = createAuthenticateMiddleware({
    findUserById: async (userId) => {
      const u = users.get(userId);
      return u ? { ...u } : null;
    },
    getJwtSecret: () => TEST_JWT_SECRET,
    getCookieName: () => 'caresync_access',
  });

  const serviceDeps = { repo, getNow: () => currentNow };

  const app = createApp({
    isProduction: false,
    enableRateLimit: false,
    enableCsrfProtection: false,
    appointmentRouterOptions: { authenticateMiddleware, serviceDeps },
    adminRouterOptions: {
      authenticateMiddleware,
      appointmentRouterOptions: { authenticateMiddleware, serviceDeps },
    },
  });

  return {
    app,
    slots,
    appointments,
    p1,
    p2,
    doc,
    admin,
    advanceClockMs: (ms: number) => {
      currentNow = new Date(currentNow.getTime() + ms);
    },
  };
}

describe('Patient Appointment Booking, Atomic Collision Prevention (Challenge 02) & Admin Monitoring', () => {
  it('enforces patient-only booking, server-derived fees, idempotency deduplication, and parallel race protection', async () => {
    const harness = createAppointmentTestHarness();

    // Operator cannot book patient appointments
    expect(
      (
        await request(harness.app)
          .post('/api/appointments')
          .set('Cookie', [`caresync_access=${harness.doc.token}`])
          .send({ slotId: 'slot-1', symptoms: 'Persistent chest tightness for 3 days.' })
      ).status,
    ).toBe(403);

    // Parallel race: two patients try to book slot-1 simultaneously -> exactly one 201 and one 409!
    const [race1, race2] = await Promise.all([
      request(harness.app)
        .post('/api/appointments')
        .set('Cookie', [`caresync_access=${harness.p1.token}`])
        .set('Idempotency-Key', 'idem-patient-one-key-0001')
        .send({
          slotId: 'slot-1',
          symptoms: 'Persistent mild chest tightness during walking.',
          consultationFee: 1, // ignored server-side
          appointmentStatus: 'Confirmed', // ignored server-side
        }),
      request(harness.app)
        .post('/api/appointments')
        .set('Cookie', [`caresync_access=${harness.p2.token}`])
        .set('Idempotency-Key', 'idem-patient-two-key-0002')
        .send({
          slotId: 'slot-1',
          symptoms: 'Shortness of breath during morning exercise.',
        }),
    ]);

    const sortedStatuses = [race1.status, race2.status].sort((a, b) => a - b);
    expect(sortedStatuses).toEqual([201, 409]);

    const winner = race1.status === 201 ? race1 : race2;
    const loser = race1.status === 409 ? race1 : race2;
    expect(loser.body.code).toBe('SLOT_ON_HOLD');

    // Verify independent status fields and authoritative fee
    expect(winner.body.data).toMatchObject({
      slotId: 'slot-1',
      consultationFee: 1200,
      currency: 'BDT',
      appointmentStatus: 'Pending',
      paymentStatus: 'Unpaid',
      consultationProgress: 'Pending',
      canCancel: true,
      canJoin: false,
    });

    // Idempotent retry by the winning patient returns same appointment (200)
    const winnerToken = race1.status === 201 ? harness.p1.token : harness.p2.token;
    const winnerKey =
      race1.status === 201 ? 'idem-patient-one-key-0001' : 'idem-patient-two-key-0002';

    const replay = await request(harness.app)
      .post('/api/appointments')
      .set('Cookie', [`caresync_access=${winnerToken}`])
      .set('Idempotency-Key', winnerKey)
      .send({ slotId: 'slot-1', symptoms: 'Retry payload for same slot.' });
    expect(replay.status).toBe(200);
    expect(replay.body.data.id).toBe(winner.body.data.id);

    // Reusing same Idempotency-Key for a different slot fails with 409 IDEMPOTENCY_CONFLICT
    const mismatch = await request(harness.app)
      .post('/api/appointments')
      .set('Cookie', [`caresync_access=${winnerToken}`])
      .set('Idempotency-Key', winnerKey)
      .send({ slotId: 'slot-2', symptoms: 'Trying to reuse key on slot-2.' });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('releases slots on patient cancellation and automatically expires stale unpaid holds', async () => {
    const harness = createAppointmentTestHarness();

    const created = await request(harness.app)
      .post('/api/appointments')
      .set('Cookie', [`caresync_access=${harness.p1.token}`])
      .set('Idempotency-Key', 'idem-cancel-flow-0001')
      .send({ slotId: 'slot-1', symptoms: 'Mild recurring headaches for two weeks.' });
    expect(created.status).toBe(201);
    const aptId = created.body.data.id as string;

    // Patient 2 cannot inspect or cancel Patient 1's appointment (403)
    expect(
      (
        await request(harness.app)
          .get(`/api/appointments/${aptId}`)
          .set('Cookie', [`caresync_access=${harness.p2.token}`])
      ).status,
    ).toBe(403);

    // Patient 1 cancels -> slot-1 immediately freed!
    const cancelled = await request(harness.app)
      .patch(`/api/appointments/${aptId}/cancel`)
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.appointmentStatus).toBe('Cancelled');
    expect(harness.slots.get('slot-1')?.status).toBe('available');

    // Patient 2 can now reserve slot-1
    const p2Reserve = await request(harness.app)
      .post('/api/appointments')
      .set('Cookie', [`caresync_access=${harness.p2.token}`])
      .set('Idempotency-Key', 'idem-p2-rebook-0002')
      .send({ slotId: 'slot-1', symptoms: 'Follow-up heart rate consultation.' });
    expect(p2Reserve.status).toBe(201);
    const p2AptId = p2Reserve.body.data.id as string;

    // Advance clock past 10-minute reservation hold -> stale hold expires and frees slot-1
    harness.advanceClockMs(11 * 60 * 1000);

    const p2Check = await request(harness.app)
      .get(`/api/appointments/${p2AptId}`)
      .set('Cookie', [`caresync_access=${harness.p2.token}`]);
    expect(p2Check.status).toBe(200);
    expect(p2Check.body.data.appointmentStatus).toBe('Cancelled');
    expect(harness.slots.get('slot-1')?.status).toBe('available');
  });

  it('provides patient counts, meeting access rules, and privacy-safe admin appointment monitoring', async () => {
    const harness = createAppointmentTestHarness(new Date('2026-12-27T04:50:00.000Z'));

    const res = await request(harness.app)
      .post('/api/appointments')
      .set('Cookie', [`caresync_access=${harness.p1.token}`])
      .send({
        slotId: 'slot-1',
        symptoms: 'Confidential clinical symptoms description.',
        medicalHistory: 'Confidential prior surgery note.',
      });
    const aptId = res.body.data.id as string;

    // Unpaid meeting access returns available: false
    const unpaidMeet = await request(harness.app)
      .get(`/api/appointments/${aptId}/meeting`)
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);
    expect(unpaidMeet.status).toBe(200);
    expect(unpaidMeet.body.data.available).toBe(false);

    // Confirm & mark paid -> inside 15-min join window -> both patient & assigned doctor get https:// meetingUrl
    const stored = harness.appointments.get(aptId)!;
    stored.appointmentStatus = 'Confirmed';
    stored.paymentStatus = 'Paid';
    stored.paidAt = new Date('2026-12-27T04:51:00.000Z');
    stored.confirmedAt = new Date('2026-12-27T04:51:00.000Z');

    const paidMeet = await request(harness.app)
      .get(`/api/appointments/${aptId}/meeting`)
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);
    expect(paidMeet.status).toBe(200);
    expect(paidMeet.body.data.available).toBe(true);
    expect(paidMeet.body.data.meetingUrl).toMatch(/^https:\/\//);

    // Confirmed paid appointment cannot be cancelled via unpaid cancel endpoint (409)
    const cancelPaid = await request(harness.app)
      .patch(`/api/appointments/${aptId}/cancel`)
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);
    expect(cancelPaid.status).toBe(409);

    // Patient list includes counts
    const listRes = await request(harness.app)
      .get('/api/appointments?group=upcoming')
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.counts).toMatchObject({ all: 1, upcoming: 1, pending_payment: 0 });

    // Admin global monitoring strips symptoms, medicalHistory, and meetingUrl
    // and supplies nested patient/doctor/department DTOs required by the Admin UI
    const adminList = await request(harness.app)
      .get('/api/admin/appointments')
      .set('Cookie', [`caresync_access=${harness.admin.token}`]);
    expect(adminList.status).toBe(200);
    expect(adminList.body.summary).toMatchObject({ total: 1, confirmed: 1 });
    expect(adminList.body.data[0]).toMatchObject({
      bookingReference: expect.stringMatching(/^CS-APT-/),
      fee: 1200,
      patient: { id: harness.p1.user._id, name: 'Patient One', email: 'p1@test.com' },
      doctor: { id: 'doctor-profile-1', name: 'Dr. Ayesha Rahman', isVerified: true },
      department: { id: 'dept-cardiology', name: 'Cardiology', slug: 'cardiology' },
    });
    expect(adminList.body.data[0].symptoms).toBeUndefined();
    expect(adminList.body.data[0].medicalHistory).toBeUndefined();
    expect(adminList.body.data[0].meetingUrl).toBeUndefined();

    const adminDetail = await request(harness.app)
      .get(`/api/admin/appointments/${aptId}`)
      .set('Cookie', [`caresync_access=${harness.admin.token}`]);
    expect(adminDetail.status).toBe(200);
    expect(adminDetail.body.data).toMatchObject({
      bookingReference: expect.stringMatching(/^CS-APT-/),
      fee: 1200,
      serviceFee: 0,
      totalPayable: 1200,
      patient: { name: 'Patient One' },
      doctor: { name: 'Dr. Ayesha Rahman' },
      department: { name: 'Cardiology' },
    });
    expect(adminDetail.body.data.timeline.length).toBeGreaterThanOrEqual(3);
    expect(adminDetail.body.data.timeline[0].type).toBe('created');
    expect(adminDetail.body.data.symptoms).toBeUndefined();
  });
});
