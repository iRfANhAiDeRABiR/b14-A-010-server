import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createAuthTestApp } from './helpers/inMemoryAuthRepo.js';

describe('Cookie CSRF Protection & Auth Rate Limiting', () => {
  it('blocks untrusted cross-site and missing-origin cookie mutations while allowing trusted client origin', async () => {
    const { app } = createAuthTestApp({ enableCsrfProtection: true });
    const agent = request.agent(app);

    await agent.post('/api/auth/register').set('Origin', 'http://localhost:3000').send({
      name: 'CSRF Test Patient',
      email: 'csrf@caresync.test',
      password: 'Password123',
      role: 'patient',
      profileImage: 'https://i.ibb.co/example/c.jpg',
    });

    // Missing Origin and Referer on cookie-authenticated mutation is rejected
    const missingOrigin = await agent.post('/api/auth/logout');
    expect(missingOrigin.status).toBe(403);
    expect(missingOrigin.body.code).toBe('CSRF_FORBIDDEN');

    // Cross-site Fetch metadata is rejected
    const crossSite = await agent
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:3000')
      .set('Sec-Fetch-Site', 'cross-site');
    expect(crossSite.status).toBe(403);
    expect(crossSite.body.code).toBe('CSRF_FORBIDDEN');

    // Trusted origin succeeds cleanly
    const validLogout = await agent.post('/api/auth/logout').set('Origin', 'http://localhost:3000');
    expect(validLogout.status).toBe(200);
  });

  it('triggers auth rate limiting cleanly without crashing when requests exceed threshold', async () => {
    const { app } = createAuthTestApp({ enableAuthRateLimiters: true });

    // Login limiter allows up to 20 per window in default config -> send 21 invalid attempts
    for (let i = 0; i < 20; i += 1) {
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'rate@test.com', password: 'WrongPassword1' });
    }

    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ email: 'rate@test.com', password: 'WrongPassword1' });

    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('RATE_LIMITED');
  });
});
