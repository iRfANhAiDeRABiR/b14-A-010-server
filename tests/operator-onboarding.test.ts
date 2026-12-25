import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import {
  createStep03TestHarness,
  SPOOFED_HTML_BYTES,
  VALID_PDF_BYTES,
} from './helpers/inMemoryStep03Harness.js';

function buildValidApplicationPayload(documentIds: string[], registrationNumber = 'BMDC-A-55120') {
  return {
    professionalTitle: 'Senior Consultant Cardiologist',
    departmentId: 'dept-cardiology',
    specialization: 'Interventional Cardiology',
    qualifications: [
      {
        degree: 'MBBS',
        institution: 'Dhaka Medical College',
        year: 2012,
      },
      {
        degree: 'FCPS (Cardiology)',
        specialization: 'Interventional Cardiology',
        institution: 'BCPS',
        year: 2018,
      },
    ],
    experience: 11,
    registrationNumber,
    biography:
      'Board-certified interventional cardiologist specializing in preventive cardiology, hypertension, and non-invasive diagnostics.',
    medicalConditions: ['Hypertension', 'Arrhythmia'],
    clinicRequestName: 'CareSync Heart Institute',
    clinicAddress: 'House 14, Road 7, Dhanmondi, Dhaka',
    city: 'Dhaka',
    consultationFee: 1500,
    consultationModes: ['Online', 'In-Person'],
    documentIds,
  };
}

describe('Operator Professional Onboarding & Private Credentials (/api/operator)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('enforces operator role, returns 404 before submission, stores private PDFs without leaking storageKey, and submits pending profile', async () => {
    const harness = await createStep03TestHarness();
    cleanups.push(harness.cleanup);

    const { token: patientToken } = harness.seedUser({
      name: 'Regular Patient',
      email: 'patient@example.com',
      role: 'patient',
    });

    const { token: doctorToken, user: doctorUser } = harness.seedUser({
      name: 'Dr. Mahmud Hasan',
      email: 'dr.mahmud@example.com',
      role: 'operator',
    });

    // Patient blocked from operator routes
    expect(
      (
        await request(harness.app)
          .get('/api/operator/profile')
          .set('Cookie', [`caresync_access=${patientToken}`])
      ).status,
    ).toBe(403);

    // Unsubmitted operator receives 404
    expect(
      (
        await request(harness.app)
          .get('/api/operator/profile')
          .set('Cookie', [`caresync_access=${doctorToken}`])
      ).status,
    ).toBe(404);

    // Spoofed HTML file disguised as PDF is rejected
    const spoofRes = await request(harness.app)
      .post('/api/operator/documents')
      .set('Cookie', [`caresync_access=${doctorToken}`])
      .field('category', 'medical_license')
      .attach('document', SPOOFED_HTML_BYTES, {
        filename: 'license.pdf',
        contentType: 'application/pdf',
      });
    expect(spoofRes.status).toBe(415);

    // Valid PDF upload saved privately; response omits storageKey
    const uploadRes = await request(harness.app)
      .post('/api/operator/documents')
      .set('Cookie', [`caresync_access=${doctorToken}`])
      .field('category', 'medical_license')
      .attach('document', VALID_PDF_BYTES, {
        filename: 'bmdc-license.pdf',
        contentType: 'application/pdf',
      });
    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.data).toMatchObject({
      category: 'medical_license',
      mimeType: 'application/pdf',
    });
    expect(uploadRes.body.data.storageKey).toBeUndefined();

    const docId = uploadRes.body.data.id as string;

    // Submit application (even if client attempts to inject approved/isVerified)
    const submitRes = await request(harness.app)
      .put('/api/operator/profile')
      .set('Cookie', [`caresync_access=${doctorToken}`])
      .send({
        ...buildValidApplicationPayload([docId]),
        applicationStatus: 'approved',
        isVerified: true,
      });

    expect(submitRes.status).toBe(200);
    expect(submitRes.body.data).toMatchObject({
      applicationStatus: 'pending',
      isVerified: false,
      canManageSlots: false,
      registrationNumber: 'BMDC-A-55120',
      departmentName: 'Cardiology',
    });
    expect(submitRes.body.data.documents).toHaveLength(1);
    expect(harness.users.get(doctorUser._id)?.professionalApplicationStatus).toBe('pending');

    // Subsequent GET returns 200 with full submitted profile
    const getRes = await request(harness.app)
      .get('/api/operator/profile')
      .set('Cookie', [`caresync_access=${doctorToken}`]);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.registrationNumber).toBe('BMDC-A-55120');
  });

  it('prevents document hijacking, rejects duplicate BMDC registration numbers, and supports rejected application resubmission', async () => {
    const harness = await createStep03TestHarness();
    cleanups.push(harness.cleanup);

    const { token: doc1Token, user: doc1User } = harness.seedUser({
      name: 'Dr. First',
      email: 'dr1@example.com',
      role: 'operator',
    });
    const { token: doc2Token } = harness.seedUser({
      name: 'Dr. Second',
      email: 'dr2@example.com',
      role: 'operator',
    });

    // Doctor 1 uploads document and submits
    const doc1Upload = await request(harness.app)
      .post('/api/operator/documents')
      .set('Cookie', [`caresync_access=${doc1Token}`])
      .field('category', 'medical_license')
      .attach('document', VALID_PDF_BYTES, {
        filename: 'doc1.pdf',
        contentType: 'application/pdf',
      });
    const doc1FileId = doc1Upload.body.data.id as string;

    const firstSubmit = await request(harness.app)
      .put('/api/operator/profile')
      .set('Cookie', [`caresync_access=${doc1Token}`])
      .send(buildValidApplicationPayload([doc1FileId], 'BMDC-UNIQUE-999'));
    expect(firstSubmit.status).toBe(200);

    // Doctor 2 cannot reference Doctor 1's verification document
    const hijackRes = await request(harness.app)
      .put('/api/operator/profile')
      .set('Cookie', [`caresync_access=${doc2Token}`])
      .send(buildValidApplicationPayload([doc1FileId], 'BMDC-OTHER-111'));
    expect(hijackRes.status).toBe(400);

    // Doctor 2 uploads own document but tries duplicate BMDC number -> 409
    const doc2Upload = await request(harness.app)
      .post('/api/operator/documents')
      .set('Cookie', [`caresync_access=${doc2Token}`])
      .field('category', 'medical_license')
      .attach('document', VALID_PDF_BYTES, {
        filename: 'doc2.pdf',
        contentType: 'application/pdf',
      });
    const dupRegRes = await request(harness.app)
      .put('/api/operator/profile')
      .set('Cookie', [`caresync_access=${doc2Token}`])
      .send(buildValidApplicationPayload([doc2Upload.body.data.id as string], 'bmdc-unique-999'));
    expect(dupRegRes.status).toBe(409);
    expect(dupRegRes.body.code).toBe('REGISTRATION_NUMBER_EXISTS');

    // Simulate rejection on Doctor 1, then verify resubmission resets status to pending & clears rejectionReason
    const doc1Profile = [...harness.profiles.values()].find(
      (p) => String(p.userId) === doc1User._id,
    )!;
    doc1Profile.applicationStatus = 'rejected';
    doc1Profile.rejectionReason = 'Please upload a clearer scan of your license.';
    doc1Profile.isVerified = false;

    const resubmitRes = await request(harness.app)
      .put('/api/operator/profile')
      .set('Cookie', [`caresync_access=${doc1Token}`])
      .send(buildValidApplicationPayload([doc1FileId], 'BMDC-UNIQUE-999'));
    expect(resubmitRes.status).toBe(200);
    expect(resubmitRes.body.data.applicationStatus).toBe('pending');
    expect(resubmitRes.body.data.rejectionReason).toBeNull();
    expect(resubmitRes.body.data.isVerified).toBe(false);
  });
});
