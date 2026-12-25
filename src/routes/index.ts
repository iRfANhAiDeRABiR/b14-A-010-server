import { Router } from 'express';

import type { DatabaseReadinessState } from '../config/database.js';
import { createAdminRouter, type AdminRouterOptions } from '../modules/admin/admin.route.js';
import { createAiRouter, type AiRouterOptions } from '../modules/ai/ai.route.js';
import {
  createAnalyticsRouter,
  type AnalyticsRouterOptions,
} from '../modules/analytics/analytics.route.js';
import {
  createAppointmentRouter,
  type AppointmentRouterOptions,
} from '../modules/appointments/appointment.route.js';
import { createAuthRouter, type AuthRouterOptions } from '../modules/auth/auth.route.js';
import { createClinicRouter, type ClinicRouterOptions } from '../modules/clinics/clinic.route.js';
import {
  createPublicDepartmentRouter,
  type DepartmentRouterOptions,
} from '../modules/departments/department.route.js';
import { createDoctorRouter, type DoctorRouterOptions } from '../modules/doctors/doctor.route.js';
import { createHealthRouter } from '../modules/health/health.route.js';
import { createHomeRouter, type HomeRouterOptions } from '../modules/home/home.route.js';
import {
  createOperatorRouter,
  type OperatorRouterOptions,
} from '../modules/operator/operator.route.js';
import {
  createPaymentRouter,
  type PaymentRouterOptions,
} from '../modules/payments/payment.route.js';
import {
  createProfileRouter,
  type ProfileRouterOptions,
} from '../modules/profile/profile.route.js';
import {
  createSavedSpecialistRouter,
  type SavedSpecialistRouterOptions,
} from '../modules/savedSpecialists/savedSpecialist.route.js';
import { createSlotRouter, type SlotRouterOptions } from '../modules/slots/slot.route.js';
import {
  createContactRouter,
  type ContactRouterOptions,
} from '../modules/support/support.route.js';

export interface ApiRouterOptions {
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
}

export function createApiRouter(options: ApiRouterOptions = {}): Router {
  const apiRouter = Router();

  apiRouter.use(
    '/health',
    createHealthRouter({ checkDatabaseReadiness: options.checkDatabaseReadiness }),
  );

  apiRouter.use('/home', createHomeRouter(options.homeRouterOptions));
  apiRouter.use('/auth', createAuthRouter(options.authRouterOptions));
  apiRouter.use('/profile', createProfileRouter(options.profileRouterOptions));
  apiRouter.use('/operator', createOperatorRouter(options.operatorRouterOptions));
  apiRouter.use('/admin', createAdminRouter(options.adminRouterOptions));
  apiRouter.use('/departments', createPublicDepartmentRouter(options.departmentRouterOptions));
  apiRouter.use('/clinics', createClinicRouter(options.clinicRouterOptions));
  apiRouter.use('/doctors', createDoctorRouter(options.doctorRouterOptions));
  apiRouter.use('/slots', createSlotRouter(options.slotRouterOptions));
  apiRouter.use('/appointments', createAppointmentRouter(options.appointmentRouterOptions));
  apiRouter.use('/payments', createPaymentRouter(options.paymentRouterOptions));
  apiRouter.use('/analytics', createAnalyticsRouter(options.analyticsRouterOptions));
  apiRouter.use('/ai', createAiRouter(options.aiRouterOptions));
  apiRouter.use(
    '/saved-specialists',
    createSavedSpecialistRouter(options.savedSpecialistRouterOptions),
  );
  apiRouter.use('/contact', createContactRouter(options.contactRouterOptions));

  return apiRouter;
}
