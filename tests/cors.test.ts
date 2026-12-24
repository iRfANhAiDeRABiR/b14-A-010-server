import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';

describe('CORS Allowlist & Credential Policy', () => {
  const app = createApp({
    enableRateLimit: false,
    allowedOrigins: ['http://localhost:3000', 'https://caresync-health.vercel.app'],
  });

  it('grants credentialed CORS headers for trusted client origins and handles preflight cleanly', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'http://localhost:3000');

    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(res.headers['access-control-allow-credentials']).toBe('true');

    const prodOriginRes = await request(app)
      .options('/api/health')
      .set('Origin', 'https://caresync-health.vercel.app')
      .set('Access-Control-Request-Method', 'POST');

    expect(prodOriginRes.status).toBe(204);
    expect(prodOriginRes.headers['access-control-allow-origin']).toBe(
      'https://caresync-health.vercel.app',
    );
    expect(prodOriginRes.headers['access-control-allow-credentials']).toBe('true');
  });

  it('rejects untrusted browser origins without reflecting Access-Control-Allow-Origin', async () => {
    const evilOriginRes = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil-client.example.com');

    expect(evilOriginRes.status).toBe(403);
    expect(evilOriginRes.headers['access-control-allow-origin']).toBeUndefined();
    expect(evilOriginRes.body.code).toBe('CORS_FORBIDDEN');

    // Does not automatically allow arbitrary *.vercel.app preview subdomains
    const randomVercelRes = await request(app)
      .get('/api/health')
      .set('Origin', 'https://untrusted-fork.vercel.app');

    expect(randomVercelRes.status).toBe(403);
    expect(randomVercelRes.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('allows non-browser requests without an Origin header (health probes / proxy)', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
