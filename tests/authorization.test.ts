import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { authorize } from '../src/middlewares/authorize.js';
import { createRequireApprovedOperatorMiddleware } from '../src/middlewares/requireApprovedOperator.js';
import { USER_ROLE } from '../src/modules/users/user.constants.js';
import { generateAccessToken } from '../src/utils/jwt.js';
import { hashPassword } from '../src/utils/password.js';
import {
  createAuthTestApp,
  createInMemoryAuthRepo,
  TEST_JWT_SECRET,
} from './helpers/inMemoryAuthRepo.js';

describe('Role Authorization, Stale Permissions & Approved Operator Guards', () => {
  async function setupAuthorizationApp() {
    const { repo, users } = createInMemoryAuthRepo();
    const requireApproved = createRequireApprovedOperatorMiddleware({
      isOperatorApprovedInDb: async (userId) =>
        users.get(userId)?.professionalApplicationStatus === 'approved',
    });

    const patient = await repo.createUser({
      name: 'Patient User',
      email: 'p@test.com',
      password: await hashPassword('Password1'),
      profileImage: null,
      role: 'patient',
      accountStatus: 'active',
      authProvider: 'local',
      googleId: null,
      isEmailVerified: false,
      professionalApplicationStatus: 'not-submitted',
      isVerified: false,
      tokenVersion: 0,
    });

    const pendingDoctor = await repo.createUser({
      name: 'Pending Doctor',
      email: 'doc-pending@test.com',
      password: await hashPassword('Password1'),
      profileImage: null,
      role: 'operator',
      accountStatus: 'active',
      authProvider: 'local',
      googleId: null,
      isEmailVerified: false,
      professionalApplicationStatus: 'pending',
      isVerified: false,
      tokenVersion: 0,
    });

    const approvedDoctor = await repo.createUser({
      name: 'Approved Doctor',
      email: 'doc-approved@test.com',
      password: await hashPassword('Password1'),
      profileImage: null,
      role: 'operator',
      accountStatus: 'active',
      authProvider: 'local',
      googleId: null,
      isEmailVerified: false,
      professionalApplicationStatus: 'approved',
      isVerified: false,
      tokenVersion: 0,
    });

    const admin = await repo.createUser({
      name: 'Admin User',
      email: 'admin@test.com',
      password: await hashPassword('Password1'),
      profileImage: null,
      role: 'admin',
      accountStatus: 'active',
      authProvider: 'local',
      googleId: null,
      isEmailVerified: true,
      professionalApplicationStatus: 'not-submitted',
      isVerified: false,
      tokenVersion: 0,
    });

    const { app } = createAuthTestApp({
      repo,
      enableCsrfProtection: false,
      registerDiagnosticRoutes: (expressApp, authMiddleware) => {
        expressApp.post(
          '/api/_diag/patient-only',
          authMiddleware,
          authorize(USER_ROLE.PATIENT),
          (req, res) => res.json({ success: true, user: req.user }),
        );
        expressApp.get(
          '/api/_diag/operator-only',
          authMiddleware,
          authorize(USER_ROLE.OPERATOR),
          (req, res) => res.json({ success: true, role: req.user?.role }),
        );
        expressApp.post(
          '/api/_diag/operator-slots',
          authMiddleware,
          authorize(USER_ROLE.OPERATOR),
          requireApproved,
          (req, res) => res.json({ success: true, operatorId: req.user?.id }),
        );
        expressApp.get(
          '/api/_diag/admin-only',
          authMiddleware,
          authorize(USER_ROLE.ADMIN),
          (req, res) => res.json({ success: true, role: req.user?.role }),
        );
        expressApp.get(
          '/api/_diag/staff-only',
          authMiddleware,
          authorize(USER_ROLE.ADMIN, USER_ROLE.OPERATOR),
          (req, res) => res.json({ success: true, role: req.user?.role }),
        );
      },
    });

    return {
      app,
      users,
      patientToken: generateAccessToken(
        { sub: String(patient._id), role: 'patient', tokenVersion: 0 },
        { secret: TEST_JWT_SECRET },
      ),
      pendingDoctorToken: generateAccessToken(
        { sub: String(pendingDoctor._id), role: 'operator', tokenVersion: 0 },
        { secret: TEST_JWT_SECRET },
      ),
      approvedDoctorToken: generateAccessToken(
        { sub: String(approvedDoctor._id), role: 'operator', tokenVersion: 0 },
        { secret: TEST_JWT_SECRET },
      ),
      adminToken: generateAccessToken(
        { sub: String(admin._id), role: 'admin', tokenVersion: 0 },
        { secret: TEST_JWT_SECRET },
      ),
      adminId: String(admin._id),
    };
  }

  it('enforces patient, operator, admin, and multi-role boundaries accurately', async () => {
    const ctx = await setupAuthorizationApp();

    // Unauthenticated returns 401 before authorization
    expect((await request(ctx.app).get('/api/_diag/admin-only')).status).toBe(401);

    // Patient allowed on patient route, denied on operator/admin routes
    expect(
      (
        await request(ctx.app)
          .post('/api/_diag/patient-only')
          .set('Cookie', [`caresync_access=${ctx.patientToken}`])
          .send({ role: 'admin' })
      ).body.user.role,
    ).toBe('patient');
    expect(
      (
        await request(ctx.app)
          .get('/api/_diag/operator-only')
          .set('Cookie', [`caresync_access=${ctx.patientToken}`])
      ).status,
    ).toBe(403);
    expect(
      (
        await request(ctx.app)
          .get('/api/_diag/admin-only')
          .set('Cookie', [`caresync_access=${ctx.patientToken}`])
      ).status,
    ).toBe(403);

    // Operator allowed on operator & multi-role routes, denied on admin route
    expect(
      (
        await request(ctx.app)
          .get('/api/_diag/staff-only')
          .set('Cookie', [`caresync_access=${ctx.pendingDoctorToken}`])
      ).status,
    ).toBe(200);
    expect(
      (
        await request(ctx.app)
          .get('/api/_diag/admin-only')
          .set('Cookie', [`caresync_access=${ctx.approvedDoctorToken}`])
      ).status,
    ).toBe(403);

    // Admin allowed on admin route
    expect(
      (
        await request(ctx.app)
          .get('/api/_diag/admin-only')
          .set('Cookie', [`caresync_access=${ctx.adminToken}`])
      ).status,
    ).toBe(200);
  });

  it('blocks unapproved operators from restricted slot routes and enforces live DB role checks', async () => {
    const ctx = await setupAuthorizationApp();

    const pendingRes = await request(ctx.app)
      .post('/api/_diag/operator-slots')
      .set('Cookie', [`caresync_access=${ctx.pendingDoctorToken}`]);
    expect(pendingRes.status).toBe(403);
    expect(pendingRes.body.code).toBe('OPERATOR_NOT_APPROVED');

    const approvedRes = await request(ctx.app)
      .post('/api/_diag/operator-slots')
      .set('Cookie', [`caresync_access=${ctx.approvedDoctorToken}`]);
    expect(approvedRes.status).toBe(200);

    // Stale JWT claiming role:'admin' immediately loses access when DB user is demoted
    const dbAdmin = ctx.users.get(ctx.adminId)!;
    dbAdmin.role = 'patient';
    const demotedRes = await request(ctx.app)
      .get('/api/_diag/admin-only')
      .set('Cookie', [`caresync_access=${ctx.adminToken}`]);
    expect(demotedRes.status).toBe(403);
  });
});
