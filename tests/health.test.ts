import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';

describe('Health, Routing & Baseline Security', () => {
  it('returns HTTP 200 and CareSync service metadata on GET /', async () => {
    const app = createApp({ enableRateLimit: false });
    const res = await request(app).get('/');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/i);
    expect(res.body).toEqual({
      success: true,
      message: 'CareSync API is running',
      data: {
        service: 'CareSync API',
        version: '1.0.0',
      },
    });
  });

  it('returns HTTP 200 and live ISO timestamp on GET /api/health', async () => {
    const app = createApp({ enableRateLimit: false });
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe('CareSync API is healthy');
    expect(res.body.data.status).toBe('ok');
    expect(new Date(res.body.data.timestamp).toISOString()).toBe(res.body.data.timestamp);
  });

  it('returns HTTP 200 on GET /api/health/ready when controlled database state is connected', async () => {
    const app = createApp({
      enableRateLimit: false,
      checkDatabaseReadiness: () => ({ connected: true, status: 'connected' }),
    });

    const res = await request(app).get('/api/health/ready');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      message: 'CareSync API is ready',
      data: {
        status: 'ready',
        database: 'connected',
      },
    });
  });

  it('returns HTTP 503 on GET /api/health/ready when controlled database state is disconnected', async () => {
    const app = createApp({
      enableRateLimit: false,
      checkDatabaseReadiness: () => ({ connected: false, status: 'disconnected' }),
    });

    const res = await request(app).get('/api/health/ready');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      success: false,
      message: 'Service temporarily unavailable',
      data: {
        status: 'unavailable',
        database: 'disconnected',
      },
    });
  });

  it('returns HTTP 404 with consistent JSON error structure for unknown GET and POST routes', async () => {
    const app = createApp({ enableRateLimit: false });

    const getRes = await request(app).get('/api/non-existent-endpoint?secret=hidden');
    expect(getRes.status).toBe(404);
    expect(getRes.body).toEqual({
      success: false,
      message: 'Route not found',
      code: 'ROUTE_NOT_FOUND',
    });

    const postRes = await request(app).post('/api/non-existent-endpoint').send({ ok: true });
    expect(postRes.status).toBe(404);
    expect(postRes.body).toEqual({
      success: false,
      message: 'Route not found',
      code: 'ROUTE_NOT_FOUND',
    });
  });

  it('disables x-powered-by identification header and sets Helmet & Request-Id security headers', async () => {
    const app = createApp({ enableRateLimit: false });
    const res = await request(app).get('/api/health');

    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(typeof res.headers['x-request-id']).toBe('string');
    expect(res.headers['x-request-id']!.length).toBeGreaterThan(0);
  });

  it('enforces baseline HTTP 429 rate limiting on /api routes without blocking health probes', async () => {
    const app = createApp({
      enableRateLimit: true,
      rateLimitWindowMs: 60_000,
      rateLimitMax: 2,
    });

    await request(app).get('/api/unknown-1');
    await request(app).get('/api/unknown-2');

    const limited = await request(app).get('/api/unknown-3');
    expect(limited.status).toBe(429);
    expect(limited.body).toEqual({
      success: false,
      message: 'Too many requests. Please try again later.',
      code: 'RATE_LIMITED',
    });

    // Health endpoints remain unblocked even after client traffic reaches threshold
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
  });
});
