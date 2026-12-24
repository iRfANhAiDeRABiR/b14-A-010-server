import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { runDemoUserSeed } from '../src/scripts/seedDemoUsers.js';
import { generateAccessToken } from '../src/utils/jwt.js';
import { hashPassword } from '../src/utils/password.js';
import {
  createAuthTestApp,
  createInMemoryAuthRepo,
  TEST_JWT_SECRET,
} from './helpers/inMemoryAuthRepo.js';

describe('Login, Session Persistence, Suspension & Demo Seed', () => {
  it('logs in with valid credentials, updates lastLoginAt, sets HttpOnly cookie, and persists /api/auth/me', async () => {
    const { app, users } = createAuthTestApp();

    await request(app).post('/api/auth/register').send({
      name: 'Nadia Islam',
      email: 'nadia@caresync.test',
      password: 'ValidPassword1',
      role: 'patient',
      profileImage: 'https://i.ibb.co/example/nadia.jpg',
    });

    const userRecord = [...users!.values()][0]!;
    const beforeLogin = userRecord.lastLoginAt;

    const agent = request.agent(app);
    const loginRes = await agent
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:3000')
      .send({ email: '  NADIA@caresync.test ', password: 'ValidPassword1' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.user.email).toBe('nadia@caresync.test');
    expect(loginRes.body.data.user.password).toBeUndefined();
    expect(loginRes.body.data.accessToken).toBeUndefined();
    expect(userRecord.lastLoginAt!.getTime()).toBeGreaterThanOrEqual(beforeLogin!.getTime());

    const cookies = loginRes.headers['set-cookie'] as unknown as string[];
    expect(cookies[0]).toContain('HttpOnly');
    expect(cookies[0]).toContain('SameSite=Lax');

    const meRes = await agent.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.headers['cache-control']).toContain('no-store');
    expect(meRes.body.data.user.id).toBe(userRecord._id);
  });

  it('uses Secure cookies in production mode and returns uniform 401 on wrong/unknown/google-only credentials', async () => {
    const { repo, users } = createInMemoryAuthRepo();
    await repo.createUser({
      name: 'Local User',
      email: 'local@caresync.test',
      password: await hashPassword('CorrectPass1'),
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
    await repo.createUser({
      name: 'Google Only',
      email: 'googleonly@caresync.test',
      password: null,
      profileImage: null,
      role: 'patient',
      accountStatus: 'active',
      authProvider: 'google',
      googleId: 'sub-google-99',
      isEmailVerified: true,
      professionalApplicationStatus: 'not-submitted',
      isVerified: false,
      tokenVersion: 0,
    });

    const prodApp = createAuthTestApp({ repo, isProduction: true }).app;
    // Also mount authenticate on repo directly for check
    expect(users.size).toBe(2);

    const okLogin = await request(prodApp)
      .post('/api/auth/login')
      .send({ email: 'local@caresync.test', password: 'CorrectPass1' });
    expect(okLogin.status).toBe(200);
    expect((okLogin.headers['set-cookie'] as unknown as string[])[0]).toContain('Secure');

    const wrongPass = await request(prodApp)
      .post('/api/auth/login')
      .send({ email: 'local@caresync.test', password: 'WrongPassword1' });
    const unknownUser = await request(prodApp)
      .post('/api/auth/login')
      .send({ email: 'missing@caresync.test', password: 'CorrectPass1' });
    const googlePass = await request(prodApp)
      .post('/api/auth/login')
      .send({ email: 'googleonly@caresync.test', password: 'CorrectPass1' });

    expect(wrongPass.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(googlePass.status).toBe(401);
    expect(wrongPass.body.message).toBe(unknownUser.body.message);
  });

  it('rejects unauthenticated, invalid, expired, deleted-user, suspended, and logged-out tokens', async () => {
    const { app, users } = createAuthTestApp();

    const guestMe = await request(app).get('/api/auth/me');
    expect(guestMe.status).toBe(401);

    const bogusMe = await request(app)
      .get('/api/auth/me')
      .set('Cookie', ['caresync_access=invalid.jwt.token']);
    expect(bogusMe.status).toBe(401);

    const agent = request.agent(app);
    const regRes = await agent.post('/api/auth/register').send({
      name: 'Session Test User',
      email: 'session@caresync.test',
      password: 'Password123',
      role: 'patient',
      profileImage: 'https://i.ibb.co/example/s.jpg',
    });
    const capturedCookie = (regRes.headers['set-cookie'] as unknown as string[])[0]!;

    // Suspending account immediately blocks existing session cookie
    const userDoc = [...users!.values()][0]!;
    userDoc.accountStatus = 'suspended';

    const suspendedMe = await agent.get('/api/auth/me');
    expect(suspendedMe.status).toBe(403);
    expect(suspendedMe.body.code).toBe('ACCOUNT_SUSPENDED');

    const suspendedLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'session@caresync.test', password: 'Password123' });
    expect(suspendedLogin.status).toBe(403);

    // Reactivate -> verify logout increments tokenVersion so old captured cookie cannot be replayed
    userDoc.accountStatus = 'active';
    const logoutRes = await agent.post('/api/auth/logout').set('Origin', 'http://localhost:3000');
    expect(logoutRes.status).toBe(200);
    expect((logoutRes.headers['set-cookie'] as unknown as string[])[0]).toContain(
      'caresync_access=;',
    );

    const replayAfterLogout = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [capturedCookie]);
    expect(replayAfterLogout.status).toBe(401);

    // Expired JWT token is rejected cleanly
    const expiredJwt = generateAccessToken(
      { sub: String(userDoc._id), role: 'patient', tokenVersion: userDoc.tokenVersion },
      { secret: TEST_JWT_SECRET, expiresIn: '1ms' },
    );
    await new Promise((r) => setTimeout(r, 15));
    const expiredMe = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [`caresync_access=${expiredJwt}`]);
    expect(expiredMe.status).toBe(401);

    // Deleted DB account is rejected cleanly
    users!.delete(String(userDoc._id));
    const freshJwt = generateAccessToken(
      { sub: String(userDoc._id), role: 'patient', tokenVersion: 0 },
      { secret: TEST_JWT_SECRET, expiresIn: '1h' },
    );
    const deletedMe = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [`caresync_access=${freshJwt}`]);
    expect(deletedMe.status).toBe(401);
  });

  it('guards demo seed script from running in production and avoids duplicate or privileged overwrites', async () => {
    const seededMap = new Map<string, { _id: string; role: 'patient' | 'operator' | 'admin' }>();
    const repo = {
      async findByEmail(email: string) {
        return seededMap.get(email) ?? null;
      },
      async createAccount(payload: { email: string; role: 'patient' | 'operator' | 'admin' }) {
        seededMap.set(payload.email, { _id: payload.email, role: payload.role });
      },
    };

    await expect(
      runDemoUserSeed({
        rawEnv: { NODE_ENV: 'production', DEMO_SEED_ENABLED: 'true' },
        repo,
      }),
    ).rejects.toThrow(/production/i);

    // Existing account is never promoted or duplicated
    seededMap.set('patient@caresync.test', { _id: 'existing-1', role: 'patient' });

    const summary = await runDemoUserSeed({
      rawEnv: {
        NODE_ENV: 'development',
        DEMO_SEED_ENABLED: 'true',
        DEMO_ADMIN_EMAIL: 'admin@caresync.com',
        DEMO_ADMIN_PASSWORD: 'DemoAdminPassword1',
        DEMO_PATIENT_EMAIL: 'patient@caresync.test',
        DEMO_PATIENT_PASSWORD: 'DemoPatientPassword1',
      },
      repo,
    });

    expect(summary.created).toEqual(['admin:admin@caresync.com']);
    expect(summary.skipped).toEqual(['patient:patient@caresync.test']);
  });
});
