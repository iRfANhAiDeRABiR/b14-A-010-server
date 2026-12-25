import { describe, expect, it } from 'vitest';

import { parseEnvConfig } from '../src/config/env.js';

const FAKE_TEST_MONGO_URI = `${['mongodb', '+srv://'].join('')}testUser:placeholder-only@cluster0.example.invalid/caresync`;

describe('Environment Validation & Configuration Safety', () => {
  const VALID_BASE_ENV = {
    NODE_ENV: 'development',
    PORT: '5000',
    MONGODB_URI: FAKE_TEST_MONGO_URI,
    CLIENT_URL: 'http://localhost:3000',
    ALLOWED_ORIGINS: 'http://localhost:3000',
    LOG_LEVEL: 'info',
    JWT_SECRET: 'test-only-signing-secret-with-at-least-32-chars',
    JWT_EXPIRES_IN: '7d',
  };

  it('parses valid environment configuration and normalizes allowed origins cleanly', () => {
    const parsed = parseEnvConfig(VALID_BASE_ENV);

    expect(parsed.nodeEnv).toBe('development');
    expect(parsed.port).toBe(5000);
    expect(parsed.clientUrl).toBe('http://localhost:3000');
    expect(parsed.allowedOrigins).toEqual(['http://localhost:3000']);
    expect(parsed.trustProxy).toBe(false);
  });

  it('rejects invalid PORT values cleanly', () => {
    expect(() => parseEnvConfig({ ...VALID_BASE_ENV, PORT: '70000' })).toThrow(/PORT/);

    expect(() => parseEnvConfig({ ...VALID_BASE_ENV, PORT: 'not-a-number' })).toThrow(/PORT/);
  });

  it('fails clearly on missing or invalid MONGODB_URI without leaking secrets in error text', () => {
    expect(() => parseEnvConfig({ ...VALID_BASE_ENV, MONGODB_URI: '' })).toThrow(/MONGODB_URI/);

    let thrownMessage = '';
    try {
      parseEnvConfig({
        ...VALID_BASE_ENV,
        MONGODB_URI: 'https://secretUser:MySecretPass123@not-mongo.example.com',
      });
    } catch (error) {
      thrownMessage = error instanceof Error ? error.message : String(error);
    }

    expect(thrownMessage).toContain('MONGODB_URI');
    expect(thrownMessage).not.toContain('MySecretPass123');
    expect(thrownMessage).not.toContain('secretUser');
  });

  it('rejects wildcard CORS origins and localhost-only client origins in production mode', () => {
    expect(() => parseEnvConfig({ ...VALID_BASE_ENV, ALLOWED_ORIGINS: '*' })).toThrow(/wildcard/i);

    expect(() =>
      parseEnvConfig({
        ...VALID_BASE_ENV,
        NODE_ENV: 'production',
        CLIENT_URL: 'http://localhost:3000',
        ALLOWED_ORIGINS: '',
      }),
    ).toThrow(/localhost/i);
  });
});
