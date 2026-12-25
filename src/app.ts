import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';

import { createCorsOptionsDelegate } from './config/cors.js';
import type { DatabaseReadinessState } from './config/database.js';
import { createBaselineRateLimiter, createHelmetMiddleware } from './config/security.js';
import { APP_INFO, AUTH_DEFAULTS, REQUEST_LIMITS } from './constants/app.constants.js';
import { createCsrfProtectionMiddleware } from './middlewares/csrfProtection.js';
import { createErrorHandler } from './middlewares/errorHandler.js';
import { notFoundHandler } from './middlewares/notFound.js';
import { requestLogger } from './middlewares/requestLogger.js';
import type { AdminRouterOptions } from './modules/admin/admin.route.js';
import type { AiRouterOptions } from './modules/ai/ai.route.js';
import type { AnalyticsRouterOptions } from './modules/analytics/analytics.route.js';
import type { AppointmentRouterOptions } from './modules/appointments/appointment.route.js';
import type { AuthRouterOptions } from './modules/auth/auth.route.js';
import type { ClinicRouterOptions } from './modules/clinics/clinic.route.js';
import type { DepartmentRouterOptions } from './modules/departments/department.route.js';
import type { DoctorRouterOptions } from './modules/doctors/doctor.route.js';
import { rootHealthController } from './modules/health/health.controller.js';
import type { HomeRouterOptions } from './modules/home/home.route.js';
import type { OperatorRouterOptions } from './modules/operator/operator.route.js';
import type { PaymentRouterOptions } from './modules/payments/payment.route.js';
import type { ProfileRouterOptions } from './modules/profile/profile.route.js';
import type { SavedSpecialistRouterOptions } from './modules/savedSpecialists/savedSpecialist.route.js';
import type { SlotRouterOptions } from './modules/slots/slot.route.js';
import type { ContactRouterOptions } from './modules/support/support.route.js';
import { createApiRouter } from './routes/index.js';

export interface AppFactoryOptions {
  isProduction?: boolean;
  allowedOrigins?: string[];
  trustProxy?: false | number;
  enableRateLimit?: boolean;
  enableCsrfProtection?: boolean;
  authCookieName?: string;
  rateLimitWindowMs?: number;
  rateLimitMax?: number;
  jsonBodyLimit?: string;
  checkDatabaseReadiness?: () => DatabaseReadinessState;
  authRouterOptions?: AuthRouterOptions;
  profileRouterOptions?: ProfileRouterOptions;
  operatorRouterOptions?: OperatorRouterOptions;
  adminRouterOptions?: AdminRouterOptions;
  departmentRouterOptions?: DepartmentRouterOptions;
  clinicRouterOptions?: ClinicRouterOptions;
  doctorRouterOptions?: DoctorRouterOptions;
  homeRouterOptions?: HomeRouterOptions;
  slotRouterOptions?: SlotRouterOptions;
  appointmentRouterOptions?: AppointmentRouterOptions;
  paymentRouterOptions?: PaymentRouterOptions;
  analyticsRouterOptions?: AnalyticsRouterOptions;
  aiRouterOptions?: AiRouterOptions;
  savedSpecialistRouterOptions?: SavedSpecialistRouterOptions;
  contactRouterOptions?: ContactRouterOptions;
  registerDiagnosticRoutes?: (app: Express) => void;
}

export function createApp(options: AppFactoryOptions = {}): Express {
  const isProduction = options.isProduction ?? process.env.NODE_ENV === 'production';
  const allowedOrigins = options.allowedOrigins ?? [APP_INFO.DEFAULT_CLIENT_URL];
  const cookieName =
    options.authCookieName ?? process.env.AUTH_COOKIE_NAME ?? AUTH_DEFAULTS.DEFAULT_COOKIE_NAME;

  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', options.trustProxy ?? false);

  app.use(createHelmetMiddleware());
  app.use(requestLogger);
  app.use(cors(createCorsOptionsDelegate(allowedOrigins)));

  const bodyLimit = options.jsonBodyLimit ?? REQUEST_LIMITS.JSON_BODY_LIMIT;
  app.use(express.json({ limit: bodyLimit }));
  app.use(express.urlencoded({ extended: true, limit: REQUEST_LIMITS.URL_ENCODED_LIMIT }));
  app.use(cookieParser());

  if (options.enableCsrfProtection !== false) {
    app.use(
      createCsrfProtectionMiddleware({
        getAllowedOrigins: () => allowedOrigins,
        getCookieName: () => cookieName,
      }),
    );
  }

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
      authRouterOptions: options.authRouterOptions,
      profileRouterOptions: options.profileRouterOptions,
      operatorRouterOptions: options.operatorRouterOptions,
      adminRouterOptions: options.adminRouterOptions,
      departmentRouterOptions: options.departmentRouterOptions,
      clinicRouterOptions: options.clinicRouterOptions,
      doctorRouterOptions: options.doctorRouterOptions,
      homeRouterOptions: options.homeRouterOptions,
      slotRouterOptions: options.slotRouterOptions,
      appointmentRouterOptions: options.appointmentRouterOptions,
      paymentRouterOptions: options.paymentRouterOptions,
      analyticsRouterOptions: options.analyticsRouterOptions,
      aiRouterOptions: options.aiRouterOptions,
      savedSpecialistRouterOptions: options.savedSpecialistRouterOptions,
      contactRouterOptions: options.contactRouterOptions,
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
