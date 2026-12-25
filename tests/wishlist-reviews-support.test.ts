import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import type { AccountStatus, UserRole } from '../src/constants/app.constants.js';
import { createAuthenticateMiddleware } from '../src/middlewares/authenticate.js';
import type { StoredAppointmentRecord } from '../src/modules/appointments/appointment.service.js';
import type { StoredDepartmentRecord } from '../src/modules/departments/department.service.js';
import type {
  DoctorCatalogRepository,
  PublicCatalogDoctorSource,
} from '../src/modules/doctors/doctor.service.js';
import type {
  ReviewRepository,
  StoredPatientReview,
} from '../src/modules/reviews/review.service.js';
import type {
  SavedSpecialistEntry,
  SavedSpecialistRepository,
} from '../src/modules/savedSpecialists/savedSpecialist.service.js';
import type {
  StoredSupportTicket,
  SupportTicketRepository,
} from '../src/modules/support/support.service.js';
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

function createStep09Harness() {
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

  const patient1 = addUser('Nusrat Jahan', 'nusrat@test.com', 'patient');
  const patient2 = addUser('Karim Ahmed', 'karim@test.com', 'patient');
  const operator = addUser('Dr. Farhana Rahman', 'farhana@test.com', 'operator');
  const admin = addUser('System Admin', 'admin@test.com', 'admin');

  const departments: StoredDepartmentRecord[] = [
    {
      _id: 'dept-cardio',
      name: 'Cardiology',
      slug: 'cardiology',
      description: 'Heart care.',
      icon: 'heart',
      isActive: true,
    },
  ];

  const doctorSources: PublicCatalogDoctorSource[] = [
    {
      profile: {
        _id: 'doc-1',
        userId: operator.user._id,
        professionalTitle: 'Senior Cardiologist',
        departmentId: 'dept-cardio',
        departmentName: 'Cardiology',
        specialization: 'Cardiology',
        qualifications: [{ degree: 'MBBS', institution: 'DMC', year: 2012 }],
        experience: 12,
        registrationNumber: 'BMDC-55555',
        biography: 'Experienced cardiologist.',
        medicalConditions: ['Hypertension'],
        city: 'Dhaka',
        consultationFee: 1500,
        consultationModes: ['Online', 'In-Person'],
        averageRating: null,
        totalReviews: 0,
        applicationStatus: 'approved',
        isVerified: true,
      },
      user: {
        _id: operator.user._id,
        name: operator.user.name,
        profileImage: null,
        role: 'operator',
        accountStatus: 'active',
      },
    },
    {
      profile: {
        _id: 'doc-2',
        userId: 'u-doc-2',
        professionalTitle: 'Cardiology Specialist',
        departmentId: 'dept-cardio',
        departmentName: 'Cardiology',
        specialization: 'Interventional Cardiology',
        qualifications: [{ degree: 'MBBS', institution: 'SSMC', year: 2015 }],
        experience: 9,
        registrationNumber: 'BMDC-66666',
        biography: 'Specialist.',
        medicalConditions: ['Arrhythmia'],
        city: 'Chattogram',
        consultationFee: 1200,
        consultationModes: ['Online'],
        averageRating: 4.7,
        totalReviews: 5,
        applicationStatus: 'approved',
        isVerified: true,
      },
      user: {
        _id: 'u-doc-2',
        name: 'Dr. Mahmud Hasan',
        profileImage: null,
        role: 'operator',
        accountStatus: 'active',
      },
    },
  ];

  const doctorRepo: DoctorCatalogRepository = {
    async findEligibleDoctorSources() {
      return doctorSources.filter(
        (s) => s.user.accountStatus === 'active' && s.profile.applicationStatus === 'approved',
      );
    },
    async findEligibleDoctorSourceById(doctorId) {
      return (
        doctorSources.find(
          (s) =>
            String(s.profile._id) === doctorId &&
            s.user.accountStatus === 'active' &&
            s.profile.applicationStatus === 'approved',
        ) ?? null
      );
    },
    async findActiveDepartments() {
      return departments;
    },
    async findActiveClinics() {
      return [];
    },
  };

  // Saved specialists in-memory store
  const savedStore = new Map<string, SavedSpecialistEntry[]>();
  const savedRepo: SavedSpecialistRepository = {
    async findSavedEntriesByPatient(patientId) {
      const list = savedStore.get(patientId) ?? [];
      return [...list].sort((a, b) => b.savedAt.getTime() - a.savedAt.getTime());
    },
    async upsertSavedEntry(patientId, doctorId) {
      const list = savedStore.get(patientId) ?? [];
      if (!list.some((e) => e.doctorId === doctorId)) {
        list.push({ doctorId, savedAt: new Date(Date.now() + list.length * 1000) });
        savedStore.set(patientId, list);
      }
    },
    async deleteSavedEntry(patientId, doctorId) {
      const list = savedStore.get(patientId) ?? [];
      savedStore.set(
        patientId,
        list.filter((e) => e.doctorId !== doctorId),
      );
    },
  };

  // Appointments & Reviews in-memory store
  const appointments: StoredAppointmentRecord[] = [
    {
      _id: 'apt-completed-1',
      appointmentReference: 'CS-APT-101',
      slotId: 'slot-1',
      patientId: patient1.user._id,
      patientName: patient1.user.name,
      patientEmail: patient1.user.email,
      doctorId: 'doc-1',
      doctorUserId: operator.user._id,
      doctorName: operator.user.name,
      departmentId: 'dept-cardio',
      departmentName: 'Cardiology',
      departmentSlug: 'cardiology',
      doctorQualifications: ['MBBS'],
      doctorIsVerified: true,
      consultationMode: 'Online',
      consultationFee: 1500,
      currency: 'BDT',
      startAt: new Date('2026-12-20T04:00:00Z'),
      endAt: new Date('2026-12-20T04:30:00Z'),
      symptoms: 'Blood pressure check',
      appointmentStatus: 'Completed',
      paymentStatus: 'Paid',
      consultationProgress: 'Completed',
      attendance: 'Present',
      paymentProcessing: false,
      hasPrescription: true,
      hasConsultationNotes: false,
      hasReview: false,
      version: 2,
    },
    {
      _id: 'apt-confirmed-1',
      appointmentReference: 'CS-APT-102',
      slotId: 'slot-2',
      patientId: patient1.user._id,
      patientName: patient1.user.name,
      patientEmail: patient1.user.email,
      doctorId: 'doc-1',
      doctorUserId: operator.user._id,
      doctorName: operator.user.name,
      departmentId: 'dept-cardio',
      departmentName: 'Cardiology',
      departmentSlug: 'cardiology',
      doctorQualifications: ['MBBS'],
      doctorIsVerified: true,
      consultationMode: 'Online',
      consultationFee: 1500,
      currency: 'BDT',
      startAt: new Date('2026-12-30T04:00:00Z'),
      endAt: new Date('2026-12-30T04:30:00Z'),
      symptoms: 'Follow-up',
      appointmentStatus: 'Confirmed',
      paymentStatus: 'Paid',
      consultationProgress: 'Pending',
      attendance: 'Not Marked',
      paymentProcessing: false,
      hasPrescription: false,
      hasConsultationNotes: false,
      hasReview: false,
      version: 1,
    },
  ];

  const reviewStore: StoredPatientReview[] = [
    {
      _id: 'rev-existing-1',
      appointmentId: 'apt-old-1',
      doctorId: 'doc-1',
      patientId: patient2.user._id,
      patientName: 'Karim A.',
      patientAvatar: null,
      rating: 4,
      comment: 'Clear guidance and punctual telehealth session.',
      isPublic: true,
      isVerifiedConsultation: true,
      createdAt: new Date('2026-12-18T10:00:00Z'),
    },
  ];

  const doctorRatingUpdates: Array<{
    doctorId: string;
    averageRating: number | null;
    totalReviews: number;
  }> = [];

  const reviewRepo: ReviewRepository = {
    async findAppointmentById(appointmentId) {
      return appointments.find((a) => String(a._id) === appointmentId) ?? null;
    },
    async findReviewByAppointmentId(appointmentId) {
      return reviewStore.find((r) => String(r.appointmentId) === appointmentId) ?? null;
    },
    async createReview(payload) {
      const created: StoredPatientReview = {
        ...payload,
        _id: `rev-${reviewStore.length + 1}`,
        createdAt: new Date('2026-12-21T10:00:00Z'),
      };
      reviewStore.push(created);
      return created;
    },
    async markAppointmentReviewed(appointmentId) {
      const apt = appointments.find((a) => String(a._id) === appointmentId);
      if (apt) apt.hasReview = true;
    },
    async findPublicReviewsByDoctor(doctorId) {
      return reviewStore.filter((r) => String(r.doctorId) === doctorId && r.isPublic);
    },
    async updateDoctorRatingSummary(doctorId, stats) {
      doctorRatingUpdates.push({ doctorId, ...stats });
    },
  };

  // Support tickets in-memory store
  const ticketStore: StoredSupportTicket[] = [];
  const supportRepo: SupportTicketRepository = {
    async findByIdempotencyKey(key) {
      return ticketStore.find((t) => t.idempotencyKey === key) ?? null;
    },
    async createTicket(payload) {
      const now = new Date('2026-12-25T10:00:00Z');
      const created: StoredSupportTicket = {
        ...payload,
        _id: `tkt-db-${ticketStore.length + 1}`,
        createdAt: now,
        updatedAt: now,
      };
      ticketStore.push(created);
      return created;
    },
    async findAllTickets() {
      return [...ticketStore];
    },
    async findByIdOrTicketRef(identifier) {
      return (
        ticketStore.find((t) => String(t._id) === identifier || t.ticketId === identifier) ?? null
      );
    },
    async updateTicketStatus({ id, status, resolutionNote, historyEvent }) {
      const found = ticketStore.find((t) => String(t._id) === id);
      if (!found) return null;
      found.status = status;
      if (resolutionNote !== undefined) found.resolutionNote = resolutionNote;
      found.history.push(historyEvent);
      found.updatedAt = new Date('2026-12-25T12:00:00Z');
      return found;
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

  const app = createApp({
    isProduction: false,
    enableRateLimit: false,
    enableCsrfProtection: false,
    savedSpecialistRouterOptions: {
      authenticateMiddleware,
      serviceDeps: {
        repo: savedRepo,
        doctorServiceDeps: { repo: doctorRepo },
      },
    },
    appointmentRouterOptions: {
      authenticateMiddleware,
      reviewServiceDeps: { repo: reviewRepo },
    },
    doctorRouterOptions: {
      serviceDeps: { repo: doctorRepo },
      reviewServiceDeps: { repo: reviewRepo },
    },
    contactRouterOptions: {
      enableRateLimit: false,
      serviceDeps: { repo: supportRepo },
    },
    adminRouterOptions: {
      authenticateMiddleware,
      ticketServiceDeps: { repo: supportRepo },
    },
  });

  return { app, patient1, patient2, operator, admin, doctorSources, doctorRatingUpdates };
}

describe('Saved Specialists (Wishlist), Patient Reviews, and Support Tickets', () => {
  it('supports idempotent patient wishlist save/list/delete and omits suspended doctors', async () => {
    const h = createStep09Harness();

    // Operator cannot use patient wishlist
    expect(
      (
        await request(h.app)
          .put('/api/saved-specialists/doc-1')
          .set('Cookie', [`caresync_access=${h.operator.token}`])
      ).status,
    ).toBe(403);

    // Non-existent doctor returns 404
    expect(
      (
        await request(h.app)
          .put('/api/saved-specialists/does-not-exist')
          .set('Cookie', [`caresync_access=${h.patient1.token}`])
      ).status,
    ).toBe(404);

    // Save doc-1 twice (idempotent) and save doc-2
    const save1 = await request(h.app)
      .put('/api/saved-specialists/doc-1')
      .set('Cookie', [`caresync_access=${h.patient1.token}`]);
    expect(save1.status).toBe(200);
    expect(save1.body.data).toEqual({ doctorId: 'doc-1', saved: true });

    const save1Again = await request(h.app)
      .put('/api/saved-specialists/doc-1')
      .set('Cookie', [`caresync_access=${h.patient1.token}`]);
    expect(save1Again.status).toBe(200);

    await request(h.app)
      .put('/api/saved-specialists/doc-2')
      .set('Cookie', [`caresync_access=${h.patient1.token}`]);

    const listRes = await request(h.app)
      .get('/api/saved-specialists')
      .set('Cookie', [`caresync_access=${h.patient1.token}`]);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(2);
    expect(listRes.body.data[0].id).toBe('doc-2'); // newest first

    // Suspend doc-2 -> list omits doc-2 without failing
    h.doctorSources[1]!.user.accountStatus = 'suspended';
    const filteredList = await request(h.app)
      .get('/api/saved-specialists')
      .set('Cookie', [`caresync_access=${h.patient1.token}`]);
    expect(filteredList.status).toBe(200);
    expect(filteredList.body.data).toHaveLength(1);
    expect(filteredList.body.data[0].id).toBe('doc-1');

    // Idempotent delete
    const del1 = await request(h.app)
      .delete('/api/saved-specialists/doc-1')
      .set('Cookie', [`caresync_access=${h.patient1.token}`]);
    expect(del1.status).toBe(200);
    expect(del1.body.data).toEqual({ doctorId: 'doc-1', saved: false });

    const delAgain = await request(h.app)
      .delete('/api/saved-specialists/doc-1')
      .set('Cookie', [`caresync_access=${h.patient1.token}`]);
    expect(delAgain.status).toBe(200);
  });

  it('enforces completed-only single review submission, updates doctor rating, and serves paginated public reviews', async () => {
    const h = createStep09Harness();

    // Non-owner patient forbidden
    const nonOwner = await request(h.app)
      .post('/api/appointments/apt-completed-1/review')
      .set('Cookie', [`caresync_access=${h.patient2.token}`])
      .send({ rating: 5, comment: 'Trying to review someone else consultation.' });
    expect(nonOwner.status).toBe(403);

    // Non-completed appointment rejected
    const uncompleted = await request(h.app)
      .post('/api/appointments/apt-confirmed-1/review')
      .set('Cookie', [`caresync_access=${h.patient1.token}`])
      .send({ rating: 5, comment: 'Not completed yet.' });
    expect(uncompleted.status).toBe(409);

    // Owner submits valid review on completed appointment
    const created = await request(h.app)
      .post('/api/appointments/apt-completed-1/review')
      .set('Cookie', [`caresync_access=${h.patient1.token}`])
      .send({ rating: 5, comment: 'Very attentive specialist and helpful prescription.' });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      appointmentId: 'apt-completed-1',
      doctorId: 'doc-1',
      rating: 5,
    });

    // Doctor rating recomputed: (4 + 5) / 2 = 4.5 across 2 reviews
    expect(h.doctorRatingUpdates).toHaveLength(1);
    expect(h.doctorRatingUpdates[0]).toEqual({
      doctorId: 'doc-1',
      averageRating: 4.5,
      totalReviews: 2,
    });

    // Duplicate review blocked
    const dup = await request(h.app)
      .post('/api/appointments/apt-completed-1/review')
      .set('Cookie', [`caresync_access=${h.patient1.token}`])
      .send({ rating: 3, comment: 'Duplicate review attempt.' });
    expect(dup.status).toBe(409);

    // Public doctor reviews endpoint with pagination & full distribution
    const pub = await request(h.app).get('/api/doctors/doc-1/reviews?page=1&limit=1&sort=highest');
    expect(pub.status).toBe(200);
    expect(pub.body.data).toHaveLength(1);
    expect(pub.body.data[0].patientName).toBe('Nusrat J.');
    expect(pub.body.meta).toMatchObject({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(pub.body.summary).toMatchObject({
      averageRating: 4.5,
      totalReviews: 2,
    });
    expect(pub.body.summary.distribution[0]).toEqual({ stars: 5, count: 1, percentage: 50 });
    expect(pub.body.summary.distribution[1]).toEqual({ stars: 4, count: 1, percentage: 50 });
  });

  it('handles idempotent guest contact tickets with minimal response and admin ticket governance', async () => {
    const h = createStep09Harness();

    // Public guest submission
    const submit1 = await request(h.app)
      .post('/api/contact')
      .set('Idempotency-Key', 'contact-key-abc-123')
      .send({
        name: 'Tariqul Islam',
        email: 'tariq@example.com',
        subject: 'Billing & Payment Support',
        message: 'I have a question regarding my consultation invoice reference.',
      });
    expect(submit1.status).toBe(201);
    expect(Object.keys(submit1.body.data).sort()).toEqual(['createdAt', 'status', 'ticketId']);
    expect(submit1.body.data.status).toBe('Open');
    expect(submit1.body.data.ticketId).toMatch(/^CS-\d{4}-\d{5}$/);

    // Duplicate Idempotency-Key returns same ticketId
    const submit2 = await request(h.app)
      .post('/api/contact')
      .set('Idempotency-Key', 'contact-key-abc-123')
      .send({
        name: 'Tariqul Islam',
        email: 'tariq@example.com',
        subject: 'Billing & Payment Support',
        message: 'I have a question regarding my consultation invoice reference.',
      });
    expect(submit2.status).toBe(201);
    expect(submit2.body.data.ticketId).toBe(submit1.body.data.ticketId);

    // Non-admin blocked from admin tickets
    expect(
      (
        await request(h.app)
          .get('/api/admin/tickets')
          .set('Cookie', [`caresync_access=${h.patient1.token}`])
      ).status,
    ).toBe(403);

    // Admin lists tickets with summary
    const adminList = await request(h.app)
      .get('/api/admin/tickets?search=Tariqul')
      .set('Cookie', [`caresync_access=${h.admin.token}`]);
    expect(adminList.status).toBe(200);
    expect(adminList.body.data).toHaveLength(1);
    expect(adminList.body.summary).toEqual({ total: 1, open: 1, inProgress: 0, resolved: 0 });

    const ticketRef = submit1.body.data.ticketId;

    // Admin updates ticket status to in-progress with resolution note
    const updateRes = await request(h.app)
      .patch(`/api/admin/tickets/${ticketRef}/status`)
      .set('Cookie', [`caresync_access=${h.admin.token}`])
      .send({
        status: 'in-progress',
        note: 'Assigned to billing support desk for verification.',
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.status).toBe('In Progress');
    expect(updateRes.body.data.resolutionNote).toContain('billing support desk');
    expect(updateRes.body.data.history).toHaveLength(2);

    // Admin inspects ticket details
    const detailRes = await request(h.app)
      .get(`/api/admin/tickets/${ticketRef}`)
      .set('Cookie', [`caresync_access=${h.admin.token}`]);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.message).toContain('invoice reference');
  });
});
