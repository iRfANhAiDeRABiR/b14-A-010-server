import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createApp } from '../src/app.js';
import { AppError } from '../src/errors/AppError.js';
import { getValidatedData, validateRequest } from '../src/middlewares/validateRequest.js';
import { catchAsync } from '../src/utils/catchAsync.js';
import { maskSensitiveText, sanitizeLogMeta } from '../src/utils/logger.js';

const TEST_MONGO_PREFIX = ['mongodb', '+srv://'].join('');
const TEST_MONGO_HOST = ['cluster0', 'example', 'invalid'].join('.');
const buildFakeMongoUri = (user: string, pass: string, db = '') =>
  `${TEST_MONGO_PREFIX}${user}:${pass}@${TEST_MONGO_HOST}${db ? `/${db}` : ''}`;

function createErrorDiagnosticApp(isProduction = true) {
  return createApp({
    isProduction,
    enableRateLimit: false,
    jsonBodyLimit: '1kb',
    registerDiagnosticRoutes: (app) => {
      app.get('/api/_diag/conflict', (_req, _res, next) => {
        next(
          AppError.conflict(
            'This consultation slot has just been booked. Please select another available time.',
            'SLOT_CONFLICT',
          ),
        );
      });

      const registerSchema = {
        body: z.object({
          email: z.string().email('Please provide a valid email address.'),
        }),
        query: z.object({
          page: z.string().optional(),
        }),
      };

      app.post('/api/_diag/validate', validateRequest(registerSchema), (_req, res) => {
        const validated = getValidatedData<{ email: string }, { page?: string }>(res);
        res.status(200).json({ success: true, data: validated });
      });

      app.get('/api/_diag/duplicate-db', (_req, _res, next) => {
        next({ code: 11000, message: 'E11000 duplicate key error collection' });
      });

      app.get('/api/_diag/cast-error', (_req, _res, next) => {
        const err = new Error('Cast to ObjectId failed');
        err.name = 'CastError';
        next(err);
      });

      app.get(
        '/api/_diag/unexpected-crash',
        catchAsync(async () => {
          throw new Error(
            `Internal failure near ${buildFakeMongoUri('testAdmin', 'FakeTestCredential')}`,
          );
        }),
      );
    },
  });
}

describe('Centralized Error Handling, Validation & Sensitive Logging Safeguards', () => {
  it('handles AppError operational statuses and codes accurately', async () => {
    const app = createErrorDiagnosticApp(true);
    const res = await request(app).get('/api/_diag/conflict');

    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      success: false,
      message: 'This consultation slot has just been booked. Please select another available time.',
      code: 'SLOT_CONFLICT',
    });
  });

  it('validates body and query cleanly with Zod without mutating Express 5 read-only query properties', async () => {
    const app = createErrorDiagnosticApp(true);

    const invalid = await request(app)
      .post('/api/_diag/validate?page=2')
      .send({ email: 'not-an-email' });

    expect(invalid.status).toBe(400);
    expect(invalid.body.success).toBe(false);
    expect(invalid.body.code).toBe('VALIDATION_ERROR');
    expect(invalid.body.errors).toEqual([
      {
        field: 'email',
        message: 'Please provide a valid email address.',
      },
    ]);

    const valid = await request(app)
      .post('/api/_diag/validate?page=2')
      .send({ email: 'patient@caresync.test' });

    expect(valid.status).toBe(200);
    expect(valid.body.data).toEqual({
      query: { page: '2' },
      body: { email: 'patient@caresync.test' },
    });
  });

  it('returns HTTP 400 on malformed JSON and HTTP 413 on oversized request payloads', async () => {
    const app = createErrorDiagnosticApp(true);

    const malformed = await request(app)
      .post('/api/_diag/validate')
      .set('Content-Type', 'application/json')
      .send('{"brokenJson": ');

    expect(malformed.status).toBe(400);
    expect(malformed.body).toEqual({
      success: false,
      message: 'Malformed JSON in request body.',
      code: 'INVALID_JSON',
    });

    const oversized = await request(app)
      .post('/api/_diag/validate')
      .send({ email: `${'a'.repeat(1500)}@test.com` });

    expect(oversized.status).toBe(413);
    expect(oversized.body).toEqual({
      success: false,
      message: 'Request payload exceeds the allowed size limit.',
      code: 'PAYLOAD_TOO_LARGE',
    });
  });

  it('normalizes MongoDB duplicate key (11000) to HTTP 409 and CastError to HTTP 400', async () => {
    const app = createErrorDiagnosticApp(true);

    const dup = await request(app).get('/api/_diag/duplicate-db');
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE_RESOURCE');

    const cast = await request(app).get('/api/_diag/cast-error');
    expect(cast.status).toBe(400);
    expect(cast.body.code).toBe('INVALID_IDENTIFIER');
  });

  it('never leaks stack traces or sensitive error details in production 500 responses', async () => {
    const app = createErrorDiagnosticApp(true);
    const res = await request(app).get('/api/_diag/unexpected-crash');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      success: false,
      message: 'An internal server error occurred.',
      code: 'INTERNAL_ERROR',
    });
    expect(JSON.stringify(res.body)).not.toContain('FakeTestCredential');
    expect(JSON.stringify(res.body)).not.toContain('mongodb+srv');
  });

  it('redacts sensitive fields and MongoDB URIs inside structured logs', () => {
    const sanitized = sanitizeLogMeta({
      requestId: 'req-123',
      password: 'Password123',
      authorization: 'Bearer jwt-secret-token',
      symptoms: 'Chest pain',
      mongodbUri: buildFakeMongoUri('testUser', 'FakePassValue', 'caresync'),
    }) as Record<string, unknown>;

    expect(sanitized.requestId).toBe('req-123');
    expect(sanitized.password).toBe('[REDACTED]');
    expect(sanitized.authorization).toBe('[REDACTED]');
    expect(sanitized.symptoms).toBe('[REDACTED]');
    expect(sanitized.mongodbUri).toBe('[REDACTED]');

    expect(
      maskSensitiveText(`Connected to ${buildFakeMongoUri('testDbUser', 'FakeTopSecret')}`),
    ).toBe(`Connected to ${TEST_MONGO_PREFIX}[REDACTED]@${TEST_MONGO_HOST}`);
  });
});
