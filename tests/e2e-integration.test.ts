import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { parseEnvConfig } from '../src/config/env.js';
import { createAuthenticateMiddleware } from '../src/middlewares/authenticate.js';
import { createAuthService } from '../src/modules/auth/auth.service.js';
import { createInMemoryAuthRepo, TEST_JWT_SECRET } from './helpers/inMemoryAuthRepo.js';
import { createPaymentTestHarness } from './payments-gateway.test.js';

const PROD_CLIENT_ORIGIN = 'https://caresync-health.vercel.app';

describe('End-to-End Integration, Production Security & Deployment Readiness', () => {
  it('validates production Render environment configuration strictly and rejects unsafe defaults', () => {
    const validProd = parseEnvConfig({
      NODE_ENV: 'production',
      PORT: '10000',
      MONGODB_URI: 'mongodb+srv://user:pass@cluster0.example.mongodb.net/caresync',
      CLIENT_URL: PROD_CLIENT_ORIGIN,
      ALLOWED_ORIGINS: PROD_CLIENT_ORIGIN,
      SERVER_URL: 'https://caresync-api.onrender.com',
      TRUST_PROXY: 'true',
      JWT_SECRET: 'a-very-strong-production-jwt-secret-key-with-at-least-32-chars',
      AUTH_COOKIE_SAMESITE: 'lax',
      GEMINI_MODEL: 'gemini-2.5-flash',
    });

    expect(validProd.isProduction).toBe(true);
    expect(validProd.trustProxy).toBe(1);
    expect(validProd.allowedOrigins).toEqual([PROD_CLIENT_ORIGIN]);
    expect(validProd.serverUrl).toBe('https://caresync-api.onrender.com');

    // Must fail when production CLIENT_URL points exclusively to localhost
    expect(() =>
      parseEnvConfig({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://user:pass@cluster0.example.mongodb.net/caresync',
        CLIENT_URL: 'http://localhost:3000',
        JWT_SECRET: 'a-very-strong-production-jwt-secret-key-with-at-least-32-chars',
      }),
    ).toThrow(/localhost/i);

    // Must reject wildcard CORS origin
    expect(() =>
      parseEnvConfig({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://user:pass@cluster0.example.mongodb.net/caresync',
        CLIENT_URL: PROD_CLIENT_ORIGIN,
        ALLOWED_ORIGINS: '*',
        JWT_SECRET: 'a-very-strong-production-jwt-secret-key-with-at-least-32-chars',
      }),
    ).toThrow(/wildcard/i);
  });

  it('enforces full production auth lifecycle with CORS, CSRF, HttpOnly cookies, and session revocation', async () => {
    const { repo } = createInMemoryAuthRepo();
    const authService = createAuthService({
      userRepository: repo,
      getJwtConfig: () => ({
        secret: TEST_JWT_SECRET,
        expiresIn: '7d',
        googleClientId: '',
      }),
    });
    const authenticateMiddleware = createAuthenticateMiddleware({
      findUserById: (id) => repo.findById(id),
      getJwtSecret: () => TEST_JWT_SECRET,
      getCookieName: () => 'caresync_access',
    });

    const app = createApp({
      isProduction: true,
      allowedOrigins: [PROD_CLIENT_ORIGIN],
      trustProxy: 1,
      enableRateLimit: false,
      enableCsrfProtection: true,
      checkDatabaseReadiness: () => ({ connected: true, status: 'connected' }),
      authRouterOptions: {
        authService,
        authenticateMiddleware,
        enableAuthRateLimiters: false,
        getCookieSettings: () => ({
          cookieName: 'caresync_access',
          isProduction: true,
          sameSite: 'lax',
          maxAgeDays: 7,
        }),
      },
    });

    // 1. Health & readiness endpoints work cleanly
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    const ready = await request(app).get('/api/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.data).toEqual({ status: 'ready', database: 'connected' });

    // 2. Register patient from trusted production Vercel origin
    const regRes = await request(app)
      .post('/api/auth/register')
      .set('Origin', PROD_CLIENT_ORIGIN)
      .send({
        name: 'Amina Rahman',
        email: 'amina.e2e@caresync.health',
        password: 'Password123',
        role: 'patient',
        profileImage: 'https://i.ibb.co/example/amina.jpg',
      });

    expect(regRes.status).toBe(201);
    expect(regRes.headers['access-control-allow-origin']).toBe(PROD_CLIENT_ORIGIN);
    const setCookieHeader = regRes.headers['set-cookie']?.[0] ?? '';
    expect(setCookieHeader).toContain('HttpOnly');
    expect(setCookieHeader).toContain('Secure');
    const authCookie = setCookieHeader.split(';')[0]!;

    // 3. Persist authenticated session via /api/auth/me
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Origin', PROD_CLIENT_ORIGIN)
      .set('Cookie', [authCookie]);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.role).toBe('patient');

    // 4. Cross-site CSRF mutation attempt blocked with 403
    const csrfRes = await request(app)
      .post('/api/auth/logout')
      .set('Origin', 'https://evil-attacker.example.com')
      .set('Cookie', [authCookie]);
    expect(csrfRes.status).toBe(403);

    // 5. Legitimate logout revokes tokenVersion; old cookie is immediately rejected with 401
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Origin', PROD_CLIENT_ORIGIN)
      .set('Cookie', [authCookie]);
    expect(logoutRes.status).toBe(200);

    const staleMe = await request(app)
      .get('/api/auth/me')
      .set('Origin', PROD_CLIENT_ORIGIN)
      .set('Cookie', [authCookie]);
    expect(staleMe.status).toBe(401);
  });

  it('completes SSLCommerz payment via /api/payments/sslcommerz/success callback alias and streams PDF receipt', async () => {
    const h = createPaymentTestHarness({ enableCsrfProtection: true });

    // 1. Patient initiates payment
    const initRes = await request(h.app)
      .post('/api/payments/initiate')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`caresync_access=${h.p1.token}`])
      .set('Idempotency-Key', 'e2e-pay-key-001')
      .send({ appointmentId: h.aptId });

    expect(initRes.status).toBe(201);
    const { paymentId, paymentReference } = initRes.body.data;
    const storedPayment = h.payments.get(paymentId)!;

    // 2. Cross-site SSLCommerz browser form POST hits /api/payments/sslcommerz/success alias
    const callbackRes = await request(h.app)
      .post('/api/payments/sslcommerz/success')
      .set('Origin', 'https://sandbox.sslcommerz.com')
      .set('Sec-Fetch-Site', 'cross-site')
      .type('form')
      .send({
        tran_id: storedPayment.transactionId,
        val_id: 'VAL-E2E-998877',
        status: 'VALID',
        amount: '1500.00',
        currency: 'BDT',
        card_type: 'BKASH-BKash',
      });

    expect(callbackRes.status).toBe(302);
    expect(callbackRes.headers.location).toBe(
      `http://localhost:3000/success?ref=${encodeURIComponent(paymentReference)}`,
    );

    // 3. Verified status endpoint reflects confirmed booking
    const statusRes = await request(h.app)
      .get(`/api/payments/status/${paymentReference}`)
      .set('Cookie', [`caresync_access=${h.p1.token}`]);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data).toMatchObject({
      gatewayStatus: 'SUCCESS',
      paymentStatus: 'Paid',
      appointmentStatus: 'Confirmed',
    });

    // 4. Patient downloads official PDFKit consultation receipt
    const pdfRes = await request(h.app)
      .get(`/api/payments/${paymentId}/receipt`)
      .set('Cookie', [`caresync_access=${h.p1.token}`])
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.headers['x-content-type-options']).toBe('nosniff');
    expect((pdfRes.body as Buffer).subarray(0, 5).toString('utf8')).toBe('%PDF-');
  });
});
