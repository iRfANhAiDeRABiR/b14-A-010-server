import type { Server } from 'node:http';
import { fileURLToPath } from 'node:url';

import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { loadEnv } from './config/env.js';
import { REQUEST_LIMITS } from './constants/app.constants.js';
import { logger, maskSensitiveText } from './utils/logger.js';

let isShuttingDown = false;

export async function startServer(): Promise<Server> {
  const env = loadEnv();

  await connectDatabase(env.mongodbUri);

  const app = createApp({
    isProduction: env.isProduction,
    allowedOrigins: env.allowedOrigins,
    trustProxy: env.trustProxy,
    authCookieName: env.authCookieName,
    rateLimitWindowMs: env.rateLimitWindowMs,
    rateLimitMax: env.rateLimitMax,
  });

  logger.info('CareSync API initialized.');

  const server = await new Promise<Server>((resolve, reject) => {
    const instance = app.listen(env.port, '0.0.0.0', () => {
      resolve(instance);
    });
    instance.once('error', reject);
  });

  logger.info(`CareSync server is listening on port ${env.port}.`);
  logger.info(`Environment: ${env.nodeEnv}`);

  const shutdown = async (signal: string, exitCode = 0): Promise<void> => {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;

    logger.info(`Received ${signal}. Initiating graceful server shutdown...`);

    const forceTimer = setTimeout(() => {
      logger.warn('Graceful shutdown timeout elapsed. Exiting process.');
      process.exit(exitCode || 1);
    }, REQUEST_LIMITS.GRACEFUL_SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    try {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      });

      await disconnectDatabase();
      clearTimeout(forceTimer);
      logger.info('CareSync server shutdown complete.');
      process.exit(exitCode);
    } catch (error) {
      clearTimeout(forceTimer);
      const detail = error instanceof Error ? maskSensitiveText(error.message) : 'Shutdown error';
      logger.error('Error during graceful shutdown.', { detail });
      process.exit(1);
    }
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT', 0);
  });

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM', 0);
  });

  process.on('unhandledRejection', (reason: unknown) => {
    const detail = reason instanceof Error ? maskSensitiveText(reason.message) : String(reason);
    logger.error('Unhandled Promise Rejection encountered.', { detail });
    void shutdown('unhandledRejection', 1);
  });

  process.on('uncaughtException', (error: Error) => {
    logger.error('Uncaught Exception encountered.', {
      detail: maskSensitiveText(error.message),
    });
    void shutdown('uncaughtException', 1);
  });

  return server;
}

const isEntryPoint =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];

if (isEntryPoint) {
  startServer().catch(async (error: unknown) => {
    const detail = error instanceof Error ? maskSensitiveText(error.message) : 'Startup failed';
    logger.error('CareSync API startup failed.', { detail });
    try {
      await disconnectDatabase();
    } catch {
      // Ignore cleanup errors during aborted startup
    }
    process.exit(1);
  });
}
