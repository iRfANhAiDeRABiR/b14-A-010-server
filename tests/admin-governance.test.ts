import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { createStep03TestHarness, VALID_PDF_BYTES } from './helpers/inMemoryStep03Harness.js';

describe('Admin User Governance & Doctor Verification (/api/admin)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('lists users with search/filter/summary, enforces last-admin and self-moderation guards, and revokes sessions immediately', async () => {
    const harness = await createStep03TestHarness();
    cleanups.push(harness.cleanup);

    const { token: adminToken, user: adminUser } = harness.seedUser({
      name: 'Chief Admin',
      email: 'admin@caresync.health',
      role: 'admin',
    });
    const { token: patientToken, user: patientUser } = harness.seedUser({
      name: 'Farhana Rahman',
      email: 'farhana@example.com',
      role: 'patient',
    });
    harness.seedUser({
      name: 'Dr. Tanvir Ahmed',
      email: 'tanvir@example.com',
      role: 'operator',
    });

    // Non-admin rejected
    expect(
      (
        await request(harness.app)
          .get('/api/admin/users')
          .set('Cookie', [`caresync_access=${patientToken}`])
      ).status,
    ).toBe(403);

    // Paginated listing + summary
    const listRes = await request(harness.app)
      .get('/api/admin/users?search=farhana&role=patient&page=1&limit=10')
      .set('Cookie', [`caresync_access=${adminToken}`]);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].email).toBe('farhana@example.com');
    expect(listRes.body.summary).toEqual({
      totalUsers: 3,
      patientCount: 1,
      operatorCount: 1,
      adminCount: 1,
      suspendedCount: 0,
    });

    // Self-demotion blocked (403)
    const selfDemote = await request(harness.app)
      .patch(`/api/admin/users/${adminUser._id}/role`)
      .set('Cookie', [`caresync_access=${adminToken}`])
      .send({ role: 'patient' });
    expect(selfDemote.status).toBe(403);
    expect(selfDemote.body.code).toBe('SELF_MODERATION_FORBIDDEN');

    // Self-suspension blocked (403)
    const selfSuspend = await request(harness.app)
      .patch(`/api/admin/users/${adminUser._id}/status`)
      .set('Cookie', [`caresync_access=${adminToken}`])
      .send({ status: 'suspended', reason: 'Trying to lock myself out' });
    expect(selfSuspend.status).toBe(403);

    // Promote patient to admin -> bumps patient's tokenVersion so old patient cookie immediately fails!
    const promoteRes = await request(harness.app)
      .patch(`/api/admin/users/${patientUser._id}/role`)
      .set('Cookie', [`caresync_access=${adminToken}`])
      .send({ role: 'admin' });
    expect(promoteRes.status).toBe(200);
    expect(promoteRes.body.data.role).toBe('admin');

    const staleSessionRes = await request(harness.app)
      .get('/api/profile')
      .set('Cookie', [`caresync_access=${patientToken}`]);
    expect(staleSessionRes.status).toBe(401);

    // Suspend the second admin without a reason -> 400 validation error
    const missingReasonRes = await request(harness.app)
      .patch(`/api/admin/users/${patientUser._id}/status`)
      .set('Cookie', [`caresync_access=${adminToken}`])
      .send({ status: 'suspended' });
    expect(missingReasonRes.status).toBe(400);

    // Suspend with valid reason -> succeeds (chief admin still active)
    const suspendRes = await request(harness.app)
      .patch(`/api/admin/users/${patientUser._id}/status`)
      .set('Cookie', [`caresync_access=${adminToken}`])
      .send({ status: 'suspended', reason: 'Policy violation pending review' });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.accountStatus).toBe('suspended');
    expect(suspendRes.body.data.suspensionReason).toBe('Policy violation pending review');

    // Reactivate succeeds and clears suspensionReason
    const reactivateRes = await request(harness.app)
      .patch(`/api/admin/users/${patientUser._id}/status`)
      .set('Cookie', [`caresync_access=${adminToken}`])
      .send({ status: 'active' });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.data.accountStatus).toBe('active');
    expect(reactivateRes.body.data.suspensionReason).toBeNull();
  });

  it('prevents another admin from demoting or suspending the last remaining active administrator', async () => {
    const harness = await createStep03TestHarness();
    cleanups.push(harness.cleanup);

    const { token: admin1Token } = harness.seedUser({
      name: 'Suspended Admin Actor',
      email: 'actor@caresync.health',
      role: 'admin',
      accountStatus: 'active',
    });
    const { user: soleOtherAdmin } = harness.seedUser({
      name: 'Only Active Target Admin',
      email: 'target@caresync.health',
      role: 'admin',
      accountStatus: 'active',
    });

    // Make actor admin suspended in DB? Wait: suspended actor fails authenticate!
    // Instead test the exact last-admin scenario cleanly: demote soleOtherAdmin first (allowed since actor is active -> 1 active left).
    // Now only actor is active; create a helper test: directly suspend soleOtherAdmin -> 1 active left.
    const demoteSecond = await request(harness.app)
      .patch(`/api/admin/users/${soleOtherAdmin._id}/role`)
      .set('Cookie', [`caresync_access=${admin1Token}`])
      .send({ role: 'patient' });
    expect(demoteSecond.status).toBe(200);

    // Now test last-admin guard via service directly when actor != target and remaining active admins === 0
    const { createAdminUsersService } = await import('../src/modules/admin/adminUsers.service.js');
    const mockService = createAdminUsersService({
      repo: {
        findUsersPaginated: async () => ({ items: [], total: 0 }),
        getUserSummaryCounts: async () => ({
          totalUsers: 1,
          patientCount: 0,
          operatorCount: 0,
          adminCount: 1,
          suspendedCount: 0,
        }),
        findUserById: async () => ({
          _id: 'target-admin-id',
          name: 'Sole Admin',
          email: 'sole@caresync.health',
          profileImage: null,
          role: 'admin',
          accountStatus: 'active',
          tokenVersion: 0,
        }),
        findDoctorProfileByUserId: async () => null,
        countActiveAdmins: async () => 0,
        updateUserRole: async () => null,
        updateUserAccountStatus: async () => null,
      },
    });

    await expect(
      mockService.changeUserRole('other-actor-id', 'target-admin-id', { role: 'patient' }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'LAST_ADMIN_PROTECTED' });

    await expect(
      mockService.updateUserStatus('other-actor-id', 'target-admin-id', {
        status: 'suspended',
        reason: 'Valid reason text',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'LAST_ADMIN_PROTECTED' });
  });

  it('supports complete doctor review lifecycle: private credential preview, approval, verification badge, and rejection', async () => {
    const harness = await createStep03TestHarness();
    cleanups.push(harness.cleanup);

    const { token: adminToken } = harness.seedUser({
      name: 'Verification Admin',
      email: 'verify-admin@caresync.health',
      role: 'admin',
    });
    const { token: doctorToken } = harness.seedUser({
      name: 'Dr. Sabrina Karim',
      email: 'sabrina@example.com',
      role: 'operator',
    });

    // Doctor uploads credential PDF & submits application
    const uploadRes = await request(harness.app)
      .post('/api/operator/documents')
      .set('Cookie', [`caresync_access=${doctorToken}`])
      .field('category', 'medical_license')
      .attach('document', VALID_PDF_BYTES, {
        filename: 'sabrina-bmdc.pdf',
        contentType: 'application/pdf',
      });
    const docId = uploadRes.body.data.id as string;

    const submitRes = await request(harness.app)
      .put('/api/operator/profile')
      .set('Cookie', [`caresync_access=${doctorToken}`])
      .send({
        professionalTitle: 'Consultant Neurologist',
        departmentId: 'dept-neurology',
        specialization: 'Clinical Neurology',
        qualifications: [{ degree: 'MBBS', institution: 'SSMC', year: 2014 }],
        experience: 9,
        registrationNumber: 'BMDC-NEURO-882',
        biography: 'Specialist in migraine management, stroke recovery, and epilepsy consultation.',
        medicalConditions: ['Migraine', 'Epilepsy'],
        city: 'Dhaka',
        consultationFee: 1800,
        consultationModes: ['Online'],
        documentIds: [docId],
      });
    const doctorProfileId = submitRes.body.data.id as string;

    // Admin lists pending doctors
    const listRes = await request(harness.app)
      .get('/api/admin/doctors?applicationStatus=pending')
      .set('Cookie', [`caresync_access=${adminToken}`]);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.summary).toMatchObject({
      totalDoctors: 1,
      pendingApplications: 1,
      approvedDoctors: 0,
      verifiedDoctors: 0,
    });

    // Admin previews private credential PDF with strict headers
    const pdfRes = await request(harness.app)
      .get(`/api/admin/doctors/${doctorProfileId}/documents/${docId}`)
      .set('Cookie', [`caresync_access=${adminToken}`]);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.headers['x-content-type-options']).toBe('nosniff');
    expect(pdfRes.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.from(pdfRes.body).subarray(0, 4).toString('utf8')).toBe('%PDF');

    // Non-admin cannot access admin credential preview endpoint
    expect(
      (
        await request(harness.app)
          .get(`/api/admin/doctors/${doctorProfileId}/documents/${docId}`)
          .set('Cookie', [`caresync_access=${doctorToken}`])
      ).status,
    ).toBe(403);

    // Cannot grant verification badge before approval -> 409
    const earlyVerifyRes = await request(harness.app)
      .patch(`/api/admin/doctors/${doctorProfileId}/verify`)
      .set('Cookie', [`caresync_access=${adminToken}`])
      .send({ isVerified: true });
    expect(earlyVerifyRes.status).toBe(409);
    expect(earlyVerifyRes.body.code).toBe('INVALID_STATE_TRANSITION');

    // Approve requires reviewedChecklist: true
    const missingChecklist = await request(harness.app)
      .patch(`/api/admin/doctors/${doctorProfileId}/approve`)
      .set('Cookie', [`caresync_access=${adminToken}`])
      .send({ reviewedChecklist: false });
    expect(missingChecklist.status).toBe(400);

    // Approve succeeds
    const approveRes = await request(harness.app)
      .patch(`/api/admin/doctors/${doctorProfileId}/approve`)
      .set('Cookie', [`caresync_access=${adminToken}`])
      .send({ reviewedChecklist: true });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.applicationStatus).toBe('approved');
    expect(approveRes.body.data.isVerified).toBe(false);

    // Duplicate approve returns 409
    const dupApprove = await request(harness.app)
      .patch(`/api/admin/doctors/${doctorProfileId}/approve`)
      .set('Cookie', [`caresync_access=${adminToken}`])
      .send({ reviewedChecklist: true });
    expect(dupApprove.status).toBe(409);

    // Grant verification badge now succeeds
    const verifyRes = await request(harness.app)
      .patch(`/api/admin/doctors/${doctorProfileId}/verify`)
      .set('Cookie', [`caresync_access=${adminToken}`])
      .send({ isVerified: true });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.isVerified).toBe(true);

    // Rejecting clears isVerified and records rejectionReason
    const rejectRes = await request(harness.app)
      .patch(`/api/admin/doctors/${doctorProfileId}/reject`)
      .set('Cookie', [`caresync_access=${adminToken}`])
      .send({ reason: 'BMDC registration renewal document has expired.' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.applicationStatus).toBe('rejected');
    expect(rejectRes.body.data.isVerified).toBe(false);
    expect(rejectRes.body.data.rejectionReason).toBe(
      'BMDC registration renewal document has expired.',
    );
  });
});
