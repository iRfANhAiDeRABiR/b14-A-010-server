import mongoose from 'mongoose';

import { APP_INFO } from '../constants/app.constants.js';
import { logger, maskSensitiveText } from '../utils/logger.js';

export interface DatabaseReadinessState {
  connected: boolean;
  status: 'connected' | 'disconnected' | 'connecting' | 'disconnecting';
}

let inFlightConnection: Promise<typeof mongoose> | null = null;
let listenersRegistered = false;

function resolveDefaultDbName(uri: string): string | undefined {
  try {
    const withoutQuery = uri.split('?')[0] ?? '';
    const schemeRemoved = withoutQuery.replace(/^mongodb(?:\+srv)?:\/\//, '');
    const slashIndex = schemeRemoved.indexOf('/');
    if (slashIndex === -1) {
      return APP_INFO.DEFAULT_DATABASE_NAME;
    }
    const dbPart = schemeRemoved.slice(slashIndex + 1).trim();
    return dbPart.length > 0 ? undefined : APP_INFO.DEFAULT_DATABASE_NAME;
  } catch {
    return APP_INFO.DEFAULT_DATABASE_NAME;
  }
}

function formatDatabaseConnectionFailure(error: unknown): Error {
  const rawMessage = error instanceof Error ? error.message : 'Unknown database error';
  const safeMessage = maskSensitiveText(rawMessage);
  const lower = safeMessage.toLowerCase();

  if (lower.includes('authentication failed') || lower.includes('bad auth')) {
    return new Error(
      'MongoDB authentication failed. Verify the database username and password in MONGODB_URI.',
    );
  }

  if (lower.includes('enotfound') || lower.includes('querysrv') || lower.includes('econnrefused')) {
    return new Error(
      'Unable to reach the MongoDB cluster host. Check network connectivity and cluster hostname.',
    );
  }

  if (lower.includes('timed out') || lower.includes('server selection')) {
    return new Error(
      'MongoDB connection timed out. Verify MongoDB Atlas IP network access list and connectivity.',
    );
  }

  return new Error(`Failed to connect to MongoDB: ${safeMessage}`);
}

function registerConnectionEvents(): void {
  if (listenersRegistered) {
    return;
  }
  listenersRegistered = true;

  mongoose.connection.on('connected', () => {
    logger.info('MongoDB connected successfully.');
  });

  mongoose.connection.on('reconnected', () => {
    logger.info('MongoDB connection re-established.');
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB connection lost or disconnected.');
  });

  mongoose.connection.on('error', (err: unknown) => {
    const safeMsg = err instanceof Error ? maskSensitiveText(err.message) : 'Database error';
    logger.error('MongoDB runtime error observed.', { detail: safeMsg });
  });
}

export async function connectDatabase(uri: string): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  if (inFlightConnection) {
    return inFlightConnection;
  }

  registerConnectionEvents();

  const dbName = resolveDefaultDbName(uri);
  inFlightConnection = mongoose
    .connect(uri, {
      ...(dbName ? { dbName } : {}),
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 45000,
    })
    .catch((err: unknown) => {
      throw formatDatabaseConnectionFailure(err);
    })
    .finally(() => {
      inFlightConnection = null;
    });

  return inFlightConnection;
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 0) {
    return;
  }

  await mongoose.disconnect();
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}

export function getDatabaseReadiness(): DatabaseReadinessState {
  switch (mongoose.connection.readyState) {
    case 1:
      return { connected: true, status: 'connected' };
    case 2:
      return { connected: false, status: 'connecting' };
    case 3:
      return { connected: false, status: 'disconnecting' };
    case 0:
    default:
      return { connected: false, status: 'disconnected' };
  }
}
