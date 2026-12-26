export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LOG_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN =
  /password|passwd|secret|token|jwt|cookie|authorization|uri|credential|apiKey|api_key|symptom|prescription|clinicalNote/i;

const MONGO_URI_SECRET_PATTERN = /(mongodb(?:\+srv)?:\/\/)([^/@\s]+@)/gi;
const API_KEY_TOKEN_PATTERN = /\b(sk-or-v1-[a-zA-Z0-9_-]+|AIza[0-9A-Za-z_-]{20,})\b/g;

export function maskSensitiveText(text: string): string {
  return text
    .replace(MONGO_URI_SECRET_PATTERN, '$1[REDACTED]@')
    .replace(API_KEY_TOKEN_PATTERN, '[REDACTED_API_KEY]');
}

export function sanitizeLogMeta(value: unknown, depth = 0): unknown {
  if (depth > 3) {
    return '[TRUNCATED]';
  }

  if (typeof value === 'string') {
    return maskSensitiveText(value);
  }

  if (
    value === null ||
    value === undefined ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => sanitizeLogMeta(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeLogMeta(entry, depth + 1);
      }
    }
    return out;
  }

  return String(value);
}

let activeLogLevel: LogLevel = 'info';

export function setLoggerLevel(level: LogLevel): void {
  activeLogLevel = level;
}

function shouldLog(level: LogLevel): boolean {
  return LOG_PRIORITY[level] >= LOG_PRIORITY[activeLogLevel];
}

function emitLog(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
  if (!shouldLog(level)) {
    return;
  }

  const timestamp = new Date().toISOString();
  const safeMessage = maskSensitiveText(message);
  const sanitizedMeta = meta ? (sanitizeLogMeta(meta) as Record<string, unknown>) : undefined;

  const entry = {
    timestamp,
    level,
    message: safeMessage,
    ...(sanitizedMeta && Object.keys(sanitizedMeta).length > 0 ? { meta: sanitizedMeta } : {}),
  };

  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  debug: (message: string, meta?: Record<string, unknown>) => emitLog('debug', message, meta),
  info: (message: string, meta?: Record<string, unknown>) => emitLog('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => emitLog('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => emitLog('error', message, meta),
};
