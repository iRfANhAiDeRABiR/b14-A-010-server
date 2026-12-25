import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import type { AccountStatus, UserRole } from '../src/constants/app.constants.js';
import { createAuthenticateMiddleware } from '../src/middlewares/authenticate.js';
import { createRequireApprovedOperatorMiddleware } from '../src/middlewares/requireApprovedOperator.js';
import type { StoredAppointmentRecord } from '../src/modules/appointments/appointment.service.js';
import type {
  ConsultationRepository,
  StoredConsultationNoteAttachmentRecord,
  StoredPrescriptionRecord,
} from '../src/modules/consultations/consultation.service.js';
import { generateAccessToken } from '../src/utils/jwt.js';
import { createDiskPrivateStorage } from '../src/utils/privateStorage.js';
import { TEST_JWT_SECRET } from './helpers/inMemoryAuthRepo.js';
import { VALID_PDF_BYTES } from './helpers/inMemoryStep03Harness.js';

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

async function createStep06ConsultationHarness() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'caresync-step06-'));
  const storage = createDiskPrivateStorage(() => tempDir);
  const fixedNow = new Date('2026-12-28T04:00:00.000Z');

  const users = new Map<string, TestActor>();
  const appointments = new Map<string, StoredAppointmentRecord>();
  const prescriptions = new Map<string, StoredPrescriptionRecord>();
  const attachments = new Map<string, StoredConsultationNoteAttachmentRecord>();

  function addActor(input: { name: string; email: string; role: UserRole }) {
    const id = crypto.randomBytes(12).toString('hex');
    const actor: TestActor = {
      _id: id,
      name: input.name,
      email: input.email,
      profileImage: null,
      role: input.role,
      accountStatus: 'active',
      professionalApplicationStatus: input.role === 'operator' ? 'approved' : 'not-submitted',
      isVerified: input.role === 'operator',
      tokenVersion: 0,
    };
    users.set(id, actor);
    const token = generateAccessToken(
      { sub: id, role: actor.role, tokenVersion: 0 },
      { secret: TEST_JWT_SECRET },
    );
    return { actor, token };
  }

  const doc1 = addActor({ name: 'Dr. Ayesha Rahman', email: 'doc1@test.com', role: 'operator' });
  const doc2 = addActor({ name: 'Dr. Other Specialist', email: 'doc2@test.com', role: 'operator' });
  const p1 = addActor({ name: 'Nusrat Jahan', email: 'p1@test.com', role: 'patient' });
  const p2 = addActor({ name: 'Other Patient', email: 'p2@test.com', role: 'patient' });

  const aptId = crypto.randomBytes(12).toString('hex');
  appointments.set(aptId, {
    _id: aptId,
    appointmentReference: 'CS-APT-778899',
    slotId: 'slot-100',
    patientId: p1.actor._id,
    patientName: p1.actor.name,
    patientEmail: p1.actor.email,
    patientPhone: '+8801711223344',
    patientProfileImage: null,
    doctorId: 'doc-profile-1',
    doctorUserId: doc1.actor._id,
    doctorName: doc1.actor.name,
    departmentId: 'dept-cardiology',
    departmentName: 'Cardiology',
    doctorQualifications: ['MBBS', 'MD (Cardiology)'],
    doctorRegistrationNumber: 'BMDC-A-54821',
    doctorIsVerified: true,
    clinicId: 'clinic-1',
    clinicName: 'United Heart Care',
    clinicCity: 'Dhaka',
    clinicAddress: 'Gulshan-2, Dhaka',
    consultationMode: 'Online',
    consultationFee: 1500,
    currency: 'BDT',
    startAt: new Date('2026-12-28T04:30:00.000Z'), // 10:30 AM Dhaka
    endAt: new Date('2026-12-28T05:00:00.000Z'),
    symptoms: 'Private clinical symptoms — must be hidden in queue list.',
    medicalHistory: 'Private asthma history.',
    appointmentStatus: 'Confirmed',
    paymentStatus: 'Paid',
    consultationProgress: 'Pending',
    attendance: 'Not Marked',
    paymentProcessing: false,
    paidAt: new Date('2026-12-27T10:00:00.000Z'),
    confirmedAt: new Date('2026-12-27T10:00:00.000Z'),
    hasPrescription: false,
    hasConsultationNotes: false,
    hasReview: false,
    clinicalNotes: null,
    version: 1,
    createdAt: new Date('2026-12-27T09:50:00.000Z'),
    updatedAt: new Date('2026-12-27T10:00:00.000Z'),
  });

  const repo: ConsultationRepository = {
    async findDoctorAppointments(doctorUserId) {
      return [...appointments.values()]
        .filter((a) => String(a.doctorUserId) === doctorUserId)
        .map((a) => ({ ...a }));
    },
    async findAppointmentById(appointmentId) {
      const found = appointments.get(appointmentId);
      return found ? { ...found } : null;
    },
    async findPreviousCompletedVisits({ doctorUserId, patientId, excludeAppointmentId }) {
      return [...appointments.values()].filter(
        (a) =>
          String(a.doctorUserId) === doctorUserId &&
          String(a.patientId) === patientId &&
          String(a._id) !== excludeAppointmentId &&
          a.appointmentStatus === 'Completed',
      );
    },
    async updateAppointmentAttendance({ appointmentId, attendance, expectedVersion }) {
      const apt = appointments.get(appointmentId);
      if (!apt) return null;
      if (expectedVersion !== undefined && apt.version !== expectedVersion) return null;
      apt.attendance = attendance;
      apt.version += 1;
      apt.updatedAt = new Date(fixedNow);
      return { ...apt };
    },
    async updateAppointmentProgress({
      appointmentId,
      consultationProgress,
      markAppointmentCompleted,
      timestamp,
      expectedVersion,
    }) {
      const apt = appointments.get(appointmentId);
      if (!apt) return null;
      if (expectedVersion !== undefined && apt.version !== expectedVersion) return null;
      apt.consultationProgress = consultationProgress;
      if (consultationProgress === 'In-Progress') apt.startedAt = timestamp;
      if (markAppointmentCompleted) {
        apt.appointmentStatus = 'Completed';
        apt.completedAt = timestamp;
      }
      apt.version += 1;
      apt.updatedAt = timestamp;
      return { ...apt };
    },
    async updateAppointmentClinicalNotes({ appointmentId, clinicalNotes, hasVisibleNotes }) {
      const apt = appointments.get(appointmentId);
      if (!apt) return null;
      apt.clinicalNotes = clinicalNotes;
      if (hasVisibleNotes) apt.hasConsultationNotes = true;
      apt.version += 1;
      return { ...apt };
    },
    async markAppointmentPrescriptionIssued({ appointmentId, issuedAt }) {
      const apt = appointments.get(appointmentId);
      if (apt) {
        apt.hasPrescription = true;
        apt.prescriptionIssuedAt = issuedAt;
        apt.version += 1;
      }
    },
    async findPrescriptionByAppointmentId(appointmentId) {
      const rx = prescriptions.get(appointmentId);
      return rx ? { ...rx } : null;
    },
    async upsertPrescription(appointmentId, payload) {
      const existing = prescriptions.get(appointmentId);
      const id = existing ? String(existing._id) : crypto.randomBytes(12).toString('hex');
      const saved: StoredPrescriptionRecord = {
        ...payload,
        _id: id,
        createdAt: existing?.createdAt ?? new Date(fixedNow),
        updatedAt: new Date(fixedNow),
      };
      prescriptions.set(appointmentId, saved);
      return { ...saved };
    },
    async findAttachmentsByAppointmentId(appointmentId) {
      return [...attachments.values()]
        .filter((d) => String(d.appointmentId) === appointmentId)
        .map((d) => ({ ...d }));
    },
    async findAttachmentWithStorageKey(appointmentId, noteId) {
      const doc = attachments.get(noteId);
      if (!doc || String(doc.appointmentId) !== appointmentId) return null;
      return { ...doc };
    },
    async createAttachment(payload) {
      const id = crypto.randomBytes(12).toString('hex');
      const created: StoredConsultationNoteAttachmentRecord = { ...payload, _id: id };
      attachments.set(id, created);
      return { ...created };
    },
    async deleteAttachment(appointmentId, noteId) {
      const doc = attachments.get(noteId);
      if (!doc || String(doc.appointmentId) !== appointmentId) return false;
      return attachments.delete(noteId);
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

  const requireApprovedOperatorMiddleware = createRequireApprovedOperatorMiddleware({
    isOperatorApprovedInDb: async (userId) =>
      users.get(userId)?.professionalApplicationStatus === 'approved',
  });

  const consultationServiceDeps = { repo, storage, getNow: () => fixedNow };

  const app = createApp({
    isProduction: false,
    enableRateLimit: false,
    enableCsrfProtection: false,
    operatorRouterOptions: {
      authenticateMiddleware,
      requireApprovedOperatorMiddleware,
      consultationRouterOptions: { serviceDeps: consultationServiceDeps },
    },
    appointmentRouterOptions: {
      authenticateMiddleware,
      consultationServiceDeps,
    },
  });

  return {
    app,
    aptId,
    doc1,
    doc2,
    p1,
    p2,
    cleanup: async () => {
      await fs.rm(tempDir, { recursive: true, force: true });
    },
  };
}

describe('Operator Queue, Consultation Progress, Digital Prescriptions & Private Notes', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('serves privacy-minimized queue & summary, enforces attendance/progress state transitions and optimistic versioning', async () => {
    const harness = await createStep06ConsultationHarness();
    cleanups.push(harness.cleanup);

    // Queue list strictly omits symptoms and medicalHistory
    const queueRes = await request(harness.app)
      .get('/api/operator/appointments?date=2026-12-28')
      .set('Cookie', [`caresync_access=${harness.doc1.token}`]);
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.data).toHaveLength(1);
    expect(queueRes.body.data[0].symptoms).toBeUndefined();
    expect(queueRes.body.data[0].medicalHistory).toBeUndefined();
    expect(queueRes.body.summary).toMatchObject({
      date: '2026-12-28',
      scheduledCount: 1,
      remainingCount: 1,
    });

    // Cross-doctor consultation detail blocked (403)
    expect(
      (
        await request(harness.app)
          .get(`/api/operator/appointments/${harness.aptId}`)
          .set('Cookie', [`caresync_access=${harness.doc2.token}`])
      ).status,
    ).toBe(403);

    // Direct skip Pending -> Completed rejected (409)
    const skipRes = await request(harness.app)
      .patch(`/api/operator/appointments/${harness.aptId}/progress`)
      .set('Cookie', [`caresync_access=${harness.doc1.token}`])
      .send({ consultationProgress: 'Completed', version: 1 });
    expect(skipRes.status).toBe(409);

    // Optimistic version mismatch rejected (409 VERSION_CONFLICT)
    const badVer = await request(harness.app)
      .patch(`/api/operator/appointments/${harness.aptId}/attendance`)
      .set('Cookie', [`caresync_access=${harness.doc1.token}`])
      .send({ attendance: 'Present', version: 99 });
    expect(badVer.status).toBe(409);
    expect(badVer.body.code).toBe('VERSION_CONFLICT');

    // Mark Present -> version becomes 2
    const presentRes = await request(harness.app)
      .patch(`/api/operator/appointments/${harness.aptId}/attendance`)
      .set('Cookie', [`caresync_access=${harness.doc1.token}`])
      .send({ attendance: 'Present', version: 1 });
    expect(presentRes.status).toBe(200);
    expect(presentRes.body.data.attendance).toBe('Present');
    expect(presentRes.body.data.version).toBe(2);

    // Start consultation (In-Progress) -> version 3
    const startRes = await request(harness.app)
      .patch(`/api/operator/appointments/${harness.aptId}/progress`)
      .set('Cookie', [`caresync_access=${harness.doc1.token}`])
      .send({ consultationProgress: 'In-Progress', version: 2 });
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.consultationProgress).toBe('In-Progress');
    expect(startRes.body.data.startedAt).toBeTruthy();

    // Complete consultation -> atomically completes appointmentStatus
    const completeRes = await request(harness.app)
      .patch(`/api/operator/appointments/${harness.aptId}/progress`)
      .set('Cookie', [`caresync_access=${harness.doc1.token}`])
      .send({ consultationProgress: 'Completed', version: 3 });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.consultationProgress).toBe('Completed');
    expect(completeRes.body.data.appointmentStatus).toBe('Completed');
    expect(completeRes.body.data.completedAt).toBeTruthy();
  });

  it('handles digital prescription drafts, single-issue guard, PDFKit binary download, and private consultation notes visibility', async () => {
    const harness = await createStep06ConsultationHarness();
    cleanups.push(harness.cleanup);

    // Doctor saves draft prescription
    const draftRes = await request(harness.app)
      .put(`/api/operator/appointments/${harness.aptId}/prescription/draft`)
      .set('Cookie', [`caresync_access=${harness.doc1.token}`])
      .send({
        clinicalAssessment: 'Mild episodic hypertension follow-up.',
        medicines: [
          {
            name: 'Amlodipine',
            strength: '5 mg',
            dose: '1 tablet',
            frequency: 'Once daily',
            duration: '30 days',
            route: 'Oral',
            instructions: 'After breakfast',
          },
        ],
      });
    expect(draftRes.status).toBe(200);
    expect(draftRes.body.data.status).toBe('draft');

    // Patient CANNOT see draft prescription (404)
    expect(
      (
        await request(harness.app)
          .get(`/api/appointments/${harness.aptId}/prescription`)
          .set('Cookie', [`caresync_access=${harness.p1.token}`])
      ).status,
    ).toBe(404);

    // Doctor issues prescription
    const issueRes = await request(harness.app)
      .post(`/api/operator/appointments/${harness.aptId}/prescription`)
      .set('Cookie', [`caresync_access=${harness.doc1.token}`])
      .send({
        clinicalAssessment: 'Stage 1 hypertension well controlled.',
        medicines: [
          {
            name: 'Amlodipine',
            strength: '5 mg',
            dose: '1 tablet',
            frequency: 'Once daily',
            duration: '30 days',
            route: 'Oral',
            instructions: 'After breakfast',
          },
        ],
        additionalInstructions: 'Reduce sodium intake and monitor blood pressure weekly.',
        followUpDate: '2027-01-28',
        followUpInstructions: 'Return with 14-day home BP log.',
      });
    expect(issueRes.status).toBe(201);
    expect(issueRes.body.data.status).toBe('issued');
    expect(issueRes.body.data.prescriptionReference).toMatch(/^CS-RX-/);

    // Duplicate issuance rejected (409 PRESCRIPTION_ALREADY_ISSUED)
    const dupIssue = await request(harness.app)
      .post(`/api/operator/appointments/${harness.aptId}/prescription`)
      .set('Cookie', [`caresync_access=${harness.doc1.token}`])
      .send({ clinicalAssessment: 'Duplicate attempt', medicines: [] });
    expect(dupIssue.status).toBe(409);
    expect(dupIssue.body.code).toBe('PRESCRIPTION_ALREADY_ISSUED');

    // Assigned patient can view & download official PDF; unrelated patient receives 403
    expect(
      (
        await request(harness.app)
          .get(`/api/appointments/${harness.aptId}/prescription`)
          .set('Cookie', [`caresync_access=${harness.p2.token}`])
      ).status,
    ).toBe(403);

    const pdfRes = await request(harness.app)
      .get(`/api/appointments/${harness.aptId}/prescription/download`)
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.headers['x-content-type-options']).toBe('nosniff');
    expect(pdfRes.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.from(pdfRes.body).subarray(0, 5).toString('utf8')).toBe('%PDF-');

    // Consultation notes + private attachments (doctor_draft vs patient_visible)
    const notesRes = await request(harness.app)
      .post(`/api/operator/appointments/${harness.aptId}/notes`)
      .set('Cookie', [`caresync_access=${harness.doc1.token}`])
      .send({
        consultationSummary: 'Patient responding well to therapy.',
        patientInstructions: 'Continue daily 30-minute walks.',
        visibility: 'patient_visible',
      });
    expect(notesRes.status).toBe(200);

    const draftUpload = await request(harness.app)
      .post(`/api/operator/appointments/${harness.aptId}/notes/attachments`)
      .set('Cookie', [`caresync_access=${harness.doc1.token}`])
      .field('visibility', 'doctor_draft')
      .field('summary', 'Internal draft ECG trace')
      .attach('file', VALID_PDF_BYTES, {
        filename: 'draft-ecg.pdf',
        contentType: 'application/pdf',
      });
    expect(draftUpload.status).toBe(201);
    const draftNoteId = draftUpload.body.data.id as string;
    expect(draftUpload.body.data.storageKey).toBeUndefined();

    const visibleUpload = await request(harness.app)
      .post(`/api/operator/appointments/${harness.aptId}/notes/attachments`)
      .set('Cookie', [`caresync_access=${harness.doc1.token}`])
      .field('visibility', 'patient_visible')
      .field('summary', 'Patient diet plan')
      .attach('file', VALID_PDF_BYTES, {
        filename: 'diet-plan.pdf',
        contentType: 'application/pdf',
      });
    expect(visibleUpload.status).toBe(201);
    const visibleNoteId = visibleUpload.body.data.id as string;

    // Patient sees ONLY patient_visible attachment and cannot download doctor_draft
    const patientNotes = await request(harness.app)
      .get(`/api/appointments/${harness.aptId}/notes`)
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);
    expect(patientNotes.status).toBe(200);
    expect(patientNotes.body.data).toHaveLength(1);
    expect(patientNotes.body.data[0].id).toBe(visibleNoteId);

    expect(
      (
        await request(harness.app)
          .get(`/api/appointments/${harness.aptId}/notes/${draftNoteId}/download`)
          .set('Cookie', [`caresync_access=${harness.p1.token}`])
      ).status,
    ).toBe(404);

    const patientDownload = await request(harness.app)
      .get(`/api/appointments/${harness.aptId}/notes/${visibleNoteId}/download`)
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);
    expect(patientDownload.status).toBe(200);
    expect(Buffer.from(patientDownload.body).subarray(0, 5).toString('utf8')).toBe('%PDF-');

    // Doctor can delete draft attachment, cannot delete released patient_visible attachment
    expect(
      (
        await request(harness.app)
          .delete(`/api/operator/appointments/${harness.aptId}/notes/${visibleNoteId}`)
          .set('Cookie', [`caresync_access=${harness.doc1.token}`])
      ).status,
    ).toBe(409);
    expect(
      (
        await request(harness.app)
          .delete(`/api/operator/appointments/${harness.aptId}/notes/${draftNoteId}`)
          .set('Cookie', [`caresync_access=${harness.doc1.token}`])
      ).status,
    ).toBe(200);
  });
});
