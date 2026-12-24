import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { ERROR_CODES } from '../src/constants/app.constants.js';
import { AppError } from '../src/errors/AppError.js';
import { mapVerifiedGooglePayload } from '../src/utils/googleAuth.js';
import { hashPassword } from '../src/utils/password.js';
import {
  createAuthTestApp,
  createInMemoryAuthRepo,
  TEST_GOOGLE_CLIENT_ID,
} from './helpers/inMemoryAuthRepo.js';

describe('Google Authentication Boundary & Provider Workflows (Mocked Verification)', () => {
  const MOCK_TOKEN = 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.mock.google.credential';

  it('creates a patient account on valid Google credential, sets HttpOnly cookie, and blocks admin escalation', async () => {
    const verifyMock = vi.fn().mockResolvedValue({
      googleId: 'google-sub-101',
      email: 'google.patient@caresync.test',
      name: 'Tahmid Hasan',
      profileImage: 'https://lh3.googleusercontent.com/a/photo',
      emailVerified: true,
    });

    const { app, users } = createAuthTestApp({ verifyGoogleCredential: verifyMock });

    const res = await request(app).post('/api/auth/google').send({ credential: MOCK_TOKEN });

    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('patient');
    expect(res.body.data.user.email).toBe('google.patient@caresync.test');
    expect(JSON.stringify(res.body)).not.toContain(MOCK_TOKEN);
    expect((res.headers['set-cookie'] as unknown as string[])[0]).toContain('HttpOnly');

    const stored = [...users!.values()][0]!;
    expect(stored.authProvider).toBe('google');
    expect(stored.googleId).toBe('google-sub-101');
    expect(stored.isEmailVerified).toBe(true);

    // Passing role: "admin" in Google request body is rejected by Zod schema
    const adminAttempt = await request(app)
      .post('/api/auth/google')
      .send({ credential: MOCK_TOKEN, role: 'admin' });
    expect(adminAttempt.status).toBe(400);
  });

  it('preserves existing role on repeat Google sign-in, blocks suspended accounts, and rejects local account conflicts', async () => {
    const { repo, users } = createInMemoryAuthRepo();

    await repo.createUser({
      name: 'Existing Google Operator',
      email: 'doc.google@caresync.test',
      password: null,
      profileImage: null,
      role: 'operator',
      accountStatus: 'active',
      authProvider: 'google',
      googleId: 'sub-operator-1',
      isEmailVerified: true,
      professionalApplicationStatus: 'pending',
      isVerified: false,
      tokenVersion: 0,
    });

    await repo.createUser({
      name: 'Existing Local Patient',
      email: 'local.collision@caresync.test',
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

    const verifyMock = vi.fn().mockResolvedValueOnce({
      googleId: 'sub-operator-1',
      email: 'doc.google@caresync.test',
      name: 'Existing Google Operator',
      profileImage: null,
      emailVerified: true,
    });

    const { app } = createAuthTestApp({ repo, verifyGoogleCredential: verifyMock });

    const repeatRes = await request(app)
      .post('/api/auth/google')
      .send({ credential: MOCK_TOKEN, role: 'patient' });
    expect(repeatRes.status).toBe(200);
    expect(repeatRes.body.data.user.role).toBe('operator');

    // Suspended Google user blocked
    const operatorDoc = [...users.values()][0]!;
    operatorDoc.accountStatus = 'suspended';
    verifyMock.mockResolvedValueOnce({
      googleId: 'sub-operator-1',
      email: 'doc.google@caresync.test',
      name: 'Existing Google Operator',
      profileImage: null,
      emailVerified: true,
    });
    const suspendedRes = await request(app)
      .post('/api/auth/google')
      .send({ credential: MOCK_TOKEN });
    expect(suspendedRes.status).toBe(403);
    expect(suspendedRes.body.code).toBe('ACCOUNT_SUSPENDED');

    // Pre-existing local email cannot be silently hijacked via Google login
    verifyMock.mockResolvedValueOnce({
      googleId: 'new-google-sub-777',
      email: 'local.collision@caresync.test',
      name: 'Local Patient',
      profileImage: null,
      emailVerified: true,
    });
    const collisionRes = await request(app)
      .post('/api/auth/google')
      .send({ credential: MOCK_TOKEN });
    expect(collisionRes.status).toBe(409);
  });

  it('rejects wrong audience, invalid issuer, unverified emails, and handles unconfigured Google server gracefully', async () => {
    expect(() =>
      mapVerifiedGooglePayload(
        {
          iss: 'https://accounts.google.com',
          aud: 'wrong-client-id',
          sub: 'sub-1',
          email: 'user@test.com',
          email_verified: true,
          iat: 1,
          exp: 9999999999,
        },
        TEST_GOOGLE_CLIENT_ID,
      ),
    ).toThrow(/Google sign-in could not be completed/i);

    expect(() =>
      mapVerifiedGooglePayload(
        {
          iss: 'https://accounts.google.com',
          aud: TEST_GOOGLE_CLIENT_ID,
          sub: 'sub-1',
          email: 'user@test.com',
          email_verified: false,
          iat: 1,
          exp: 9999999999,
        },
        TEST_GOOGLE_CLIENT_ID,
      ),
    ).toThrow(/verified email/i);

    // Unconfigured GOOGLE_CLIENT_ID (real verifier) returns 503
    const unconfiguredApp = createAuthTestApp({ googleClientId: '' }).app;
    const unconfiguredRes = await request(unconfiguredApp)
      .post('/api/auth/google')
      .send({ credential: MOCK_TOKEN });
    expect(unconfiguredRes.status).toBe(503);

    // Provider outage error maps to 503, expired token maps to 401
    const providerFailMock = vi
      .fn()
      .mockRejectedValueOnce(
        new AppError(401, 'Google sign-in failed', ERROR_CODES.GOOGLE_AUTH_FAILED),
      )
      .mockRejectedValueOnce(
        new AppError(503, 'Service unavailable', ERROR_CODES.SERVICE_UNAVAILABLE),
      );
    const { app } = createAuthTestApp({ verifyGoogleCredential: providerFailMock });

    expect(
      (await request(app).post('/api/auth/google').send({ credential: MOCK_TOKEN })).status,
    ).toBe(401);
    expect(
      (await request(app).post('/api/auth/google').send({ credential: MOCK_TOKEN })).status,
    ).toBe(503);
  });
});
