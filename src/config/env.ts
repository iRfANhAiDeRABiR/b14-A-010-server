import dotenv from 'dotenv';
import { z } from 'zod';

import { APP_INFO, REQUEST_LIMITS } from '../constants/app.constants.js';
import { maskSensitiveText, setLoggerLevel, type LogLevel } from '../utils/logger.js';

export type NodeEnvironment = 'development' | 'test' | 'production';

export interface ServerEnvConfig {
  nodeEnv: NodeEnvironment;
  isProduction: boolean;
  isDevelopment: boolean;
  isTest: boolean;
  port: number;
  mongodbUri: string;
  clientUrl: string;
  allowedOrigins: string[];
  logLevel: LogLevel;
  trustProxy: false | number;
  rateLimitWindowMs: number;
  rateLimitMax: number;
  serverUrl: string;
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.host);
  } catch {
    return false;
  }
}

function isValidMongoUri(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed.startsWith('mongodb://') && !trimmed.startsWith('mongodb+srv://')) {
    return false;
  }
  // Must have at least a host after scheme
  const withoutScheme = trimmed.replace(/^mongodb(?:\+srv)?:\/\//, '');
  const hostPart = withoutScheme.includes('@')
    ? withoutScheme.split('@').slice(1).join('@')
    : withoutScheme;
  const host = hostPart.split('/')[0]?.trim() ?? '';
  return host.length > 0;
}

function normalizeOriginList(rawList: string | undefined, primaryClientUrl: string): string[] {
  const origins = new Set<string>([new URL(primaryClientUrl).origin]);

  if (!rawList || !rawList.trim()) {
    return [...origins];
  }

  for (const part of rawList.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed === '*' || trimmed.includes('*')) {
      throw new Error('ALLOWED_ORIGINS cannot contain wildcard origin patterns.');
    }
    if (!isValidHttpUrl(trimmed)) {
      throw new Error('ALLOWED_ORIGINS must contain valid HTTP/HTTPS origins only.');
    }
    origins.add(new URL(trimmed).origin);
  }

  return [...origins];
}

function parseTrustProxy(raw: string | undefined): false | number {
  const normalized = (raw ?? 'false').trim().toLowerCase();
  if (normalized === '' || normalized === 'false' || normalized === '0') {
    return false;
  }
  if (normalized === 'true') {
    return 1;
  }
  const parsed = Number(normalized);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) {
    throw new Error('TRUST_PROXY must be false, true, or an integer hop count between 1 and 10.');
  }
  return parsed;
}

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z
    .string()
    .optional()
    .transform((val) => (val && val.trim() !== '' ? Number(val.trim()) : APP_INFO.DEFAULT_PORT))
    .refine(
      (num) => Number.isInteger(num) && num >= 1 && num <= 65535,
      'PORT must be a valid integer between 1 and 65535.',
    ),
  MONGODB_URI: z
    .string({ error: 'MONGODB_URI is required.' })
    .trim()
    .min(1, 'MONGODB_URI is required.'),
  CLIENT_URL: z
    .string()
    .trim()
    .optional()
    .transform((val) => (val && val.length > 0 ? val : APP_INFO.DEFAULT_CLIENT_URL))
    .refine(isValidHttpUrl, 'CLIENT_URL must be a valid HTTP or HTTPS URL.'),
  ALLOWED_ORIGINS: z.string().optional(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  TRUST_PROXY: z.string().optional(),
  RATE_LIMIT_WINDOW_MS: z
    .string()
    .optional()
    .transform((val) =>
      val && val.trim() !== '' ? Number(val.trim()) : REQUEST_LIMITS.DEFAULT_RATE_LIMIT_WINDOW_MS,
    )
    .refine(
      (num) => Number.isInteger(num) && num >= 1000,
      'RATE_LIMIT_WINDOW_MS must be an integer of at least 1000 ms.',
    ),
  RATE_LIMIT_MAX: z
    .string()
    .optional()
    .transform((val) =>
      val && val.trim() !== '' ? Number(val.trim()) : REQUEST_LIMITS.DEFAULT_RATE_LIMIT_MAX,
    )
    .refine(
      (num) => Number.isInteger(num) && num >= 1,
      'RATE_LIMIT_MAX must be a positive integer.',
    ),
  SERVER_URL: z
    .string()
    .trim()
    .optional()
    .transform((val) => (val && val.length > 0 ? val : 'http://localhost:5000'))
    .refine(isValidHttpUrl, 'SERVER_URL must be a valid HTTP or HTTPS URL.'),
});

export function parseEnvConfig(rawEnv: Record<string, string | undefined>): ServerEnvConfig {
  const parsed = rawEnvSchema.safeParse(rawEnv);

  if (!parsed.success) {
    const issueMessages = parsed.error.issues.map((issue) => {
      const key = issue.path.map(String).join('.') || 'config';
      return `${key}: ${maskSensitiveText(issue.message)}`;
    });
    throw new Error(`Invalid environment configuration: ${issueMessages.join('; ')}`);
  }

  const data = parsed.data;

  if (!isValidMongoUri(data.MONGODB_URI)) {
    throw new Error(
      'Invalid environment configuration: MONGODB_URI must use the mongodb:// or mongodb+srv:// scheme with a valid cluster host.',
    );
  }

  if (
    data.NODE_ENV === 'production' &&
    data.CLIENT_URL.includes('localhost') &&
    !data.ALLOWED_ORIGINS?.trim()
  ) {
    throw new Error(
      'Invalid environment configuration: CLIENT_URL cannot point exclusively to localhost in production.',
    );
  }

  const allowedOrigins = normalizeOriginList(data.ALLOWED_ORIGINS, data.CLIENT_URL);
  const trustProxy = parseTrustProxy(data.TRUST_PROXY);

  return {
    nodeEnv: data.NODE_ENV,
    isProduction: data.NODE_ENV === 'production',
    isDevelopment: data.NODE_ENV === 'development',
    isTest: data.NODE_ENV === 'test',
    port: data.PORT,
    mongodbUri: data.MONGODB_URI,
    clientUrl: new URL(data.CLIENT_URL).origin,
    allowedOrigins,
    logLevel: data.LOG_LEVEL,
    trustProxy,
    rateLimitWindowMs: data.RATE_LIMIT_WINDOW_MS,
    rateLimitMax: data.RATE_LIMIT_MAX,
    serverUrl: new URL(data.SERVER_URL).origin,
  };
}

let cachedEnv: ServerEnvConfig | null = null;

export function loadEnv(forceReload = false): ServerEnvConfig {
  if (cachedEnv && !forceReload) {
    return cachedEnv;
  }

  dotenv.config({ quiet: true });
  cachedEnv = parseEnvConfig(process.env);
  setLoggerLevel(cachedEnv.logLevel);
  return cachedEnv;
}

export function getEnv(): ServerEnvConfig {
  if (cachedEnv) {
    return cachedEnv;
  }
  return loadEnv();
}

export function resetEnvCacheForTesting(): void {
  cachedEnv = null;
}
