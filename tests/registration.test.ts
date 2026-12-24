import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createAuthTestApp, createInMemoryAuthRepo } from './helpers/inMemoryAuthRepo.js';

describe('User Registration & Privilege Protection (POST /api/auth/register)', () => {
  const VALID_IMAGE = 'https://i.ibb.co/example/avatar.jpg';

  it('registers a valid patient with HTTP 201, hashed password, safe serializer, and HttpOnly cookie', async () => {
    const { app, users } = createAuthTestApp();

    const res = await request(app).post('/api/auth/register').send({
      name: 'আয়েশা সিদ্দিকা',
      email: '  Ayesha.Patient@Example.COM  ',
      password: 'Password123',
      role: 'patient',
      profileImage: VALID_IMAGE,
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe('ayesha.patient@example.com');
    expect(res.body.data.user.role).toBe('patient');
    expect(res.body.data.user.accountStatus).toBe('active');
    expect(res.body.data.user.password).toBeUndefined();
    expect(res.body.data.user.tokenVersion).toBeUndefined();
    expect(res.body.data.accessToken).toBeUndefined();

    const setCookieHeader = res.headers['set-cookie'];
    expect(Array.isArray(setCookieHeader)).toBe(true);
    expect(setCookieHeader![0]).toContain('caresync_access=');
    expect(setCookieHeader![0]).toContain('HttpOnly');

    const stored = [...users!.values()][0]!;
    expect(stored.password).toBeTruthy();
    expect(stored.password).not.toBe('Password123');
    expect(stored.password!.startsWith('$2')).toBe(true);
    expect(stored.isEmailVerified).toBe(false);
  });

  it('registers a valid operator without granting automatic approval or verified badge', async () => {
    const { app, users } = createAuthTestApp();

    const res = await request(app).post('/api/auth/register').send({
      name: 'Dr. Mahmudul Hasan',
      email: 'dr.mahmud@caresync.test',
      password: 'DoctorPass1',
      role: 'operator',
      profileImage: VALID_IMAGE,
    });

    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('operator');
    expect(res.body.data.user.accountStatus).toBe('active');
    expect(res.body.data.user.verificationStatus).toBe('Pending');

    const stored = [...users!.values()][0]!;
    expect(stored.professionalApplicationStatus).toBe('pending');
    expect(stored.isVerified).toBe(false);
  });

  it('rejects duplicate emails and handles concurrent duplicate submissions safely with HTTP 409', async () => {
    const { repo, users } = createInMemoryAuthRepo();
    const { app } = createAuthTestApp({ repo });

    const payload = {
      name: 'Farhana Rahman',
      email: 'farhana@caresync.test',
      password: 'ValidPassword1',
      role: 'patient',
      profileImage: VALID_IMAGE,
    };

    const [r1, r2] = await Promise.all([
      request(app).post('/api/auth/register').send(payload),
      request(app)
        .post('/api/auth/register')
        .send({ ...payload, email: 'FARHANA@CARESYNC.TEST' }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);
    expect(users.size).toBe(1);

    const conflictRes = r1.status === 409 ? r1 : r2;
    expect(conflictRes.body.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it('enforces assignment validation rules for email, name, password strength, and image URL', async () => {
    const { app } = createAuthTestApp();

    const invalidCases = [
      {
        email: 'bad-email',
        name: 'Valid Name',
        password: 'Password1',
        role: 'patient',
        profileImage: VALID_IMAGE,
      },
      {
        email: 'ok@test.com',
        name: ' ',
        password: 'Password1',
        role: 'patient',
        profileImage: VALID_IMAGE,
      },
      {
        email: 'ok@test.com',
        name: 'Valid Name',
        password: 'Short',
        role: 'patient',
        profileImage: VALID_IMAGE,
      },
      {
        email: 'ok@test.com',
        name: 'Valid Name',
        password: 'lowercaseonly',
        role: 'patient',
        profileImage: VALID_IMAGE,
      },
      {
        email: 'ok@test.com',
        name: 'Valid Name',
        password: 'UPPERCASEONLY',
        role: 'patient',
        profileImage: VALID_IMAGE,
      },
      {
        email: 'ok@test.com',
        name: 'Valid Name',
        password: 'Password1',
        role: 'patient',
        profileImage: 'javascript:alert(1)',
      },
    ];

    for (const payload of invalidCases) {
      const res = await request(app).post('/api/auth/register').send(payload);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    }
  });

  it('rejects public admin registration and ignores unexpected privileged fields', async () => {
    const { app, users } = createAuthTestApp();

    const adminAttempt = await request(app).post('/api/auth/register').send({
      name: 'Fake Admin',
      email: 'evil@caresync.test',
      password: 'Password1',
      role: 'admin',
      profileImage: VALID_IMAGE,
    });

    expect(adminAttempt.status).toBe(400);
    expect(users!.size).toBe(0);

    // Unexpected privileged properties cannot escalate an operator account
    const sneakyOperator = await request(app).post('/api/auth/register').send({
      name: 'Sneaky Doc',
      email: 'sneaky@caresync.test',
      password: 'Password1',
      role: 'operator',
      profileImage: VALID_IMAGE,
      isVerified: true,
      professionalApplicationStatus: 'approved',
      accountStatus: 'suspended',
      tokenVersion: 99,
    });

    expect(sneakyOperator.status).toBe(201);
    const stored = [...users!.values()][0]!;
    expect(stored.isVerified).toBe(false);
    expect(stored.professionalApplicationStatus).toBe('pending');
    expect(stored.accountStatus).toBe('active');
    expect(stored.tokenVersion).toBe(0);
  });
});
