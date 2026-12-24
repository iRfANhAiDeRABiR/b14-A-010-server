import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';

import { createCorsOptions } from './config/cors.js';
import type { DatabaseReadinessState } from './config/database.js';
import { createBaselineRateLimiter, createHelmetMiddleware } from './config/security.js';
import { APP_INFO, REQUEST_LIMITS } from './constants/app.constants.js';
import { createErrorHandler } from './middlewares/errorHandler.js';
import { notFoundHandler } from './middlewares/notFound.js';
import { requestLogger } from './middlewares/requestLogger.js';
import { rootHealthController } from './modules/health/health.controller.js';
import { createApiRouter } from './routes/index.js';

export interface AppFactoryOptions {
  isProduction?: boolean;
  allowedOrigins?: string[];
  trustProxy?: false | number;
  enableRateLimit?: boolean;
  rateLimitWindowMs?: number;
  rateLimitMax?: number;
  jsonBodyLimit?: string;
  checkDatabaseReadiness?: () => DatabaseReadinessState;
  registerDiagnosticRoutes?: (app: Express) => void;
}

export function createApp(options: AppFactoryOptions = {}): Express {
  const isProduction = options.isProduction ?? process.env.NODE_ENV === 'production';
  const allowedOrigins = options.allowedOrigins ?? [APP_INFO.DEFAULT_CLIENT_URL];

  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', options.trustProxy ?? false);

  app.use(createHelmetMiddleware());
  app.use(requestLogger);
  app.use(cors(createCorsOptions(allowedOrigins)));

  const bodyLimit = options.jsonBodyLimit ?? REQUEST_LIMITS.JSON_BODY_LIMIT;
  app.use(express.json({ limit: bodyLimit }));
  app.use(express.urlencoded({ extended: true, limit: REQUEST_LIMITS.URL_ENCODED_LIMIT }));
  app.use(cookieParser());

  // Root public health banner
  app.get('/', rootHealthController);

  if (options.enableRateLimit !== false) {
    app.use(
      APP_INFO.API_PREFIX,
      createBaselineRateLimiter({
        windowMs: options.rateLimitWindowMs,
        max: options.rateLimitMax,
      }),
    );
  }

  app.use(
    APP_INFO.API_PREFIX,
    createApiRouter({
      checkDatabaseReadiness: options.checkDatabaseReadiness,
    }),
  );

  // Isolated extension hook used solely by unit/integration tests
  if (options.registerDiagnosticRoutes) {
    options.registerDiagnosticRoutes(app);
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler({ isProduction }));

  return app;
}
