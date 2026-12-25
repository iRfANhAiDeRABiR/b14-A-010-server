import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../middlewares/authenticate.js';
import { authorize } from '../../middlewares/authorize.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { createAdminAnalyticsRouter } from '../analytics/analytics.route.js';
import type { AnalyticsServiceDependencies } from '../analytics/analytics.service.js';
import {
  createAdminAppointmentRouter,
  type AppointmentRouterOptions,
} from '../appointments/appointment.route.js';
import {
  createAdminDepartmentRouter,
  type DepartmentRouterOptions,
} from '../departments/department.route.js';
import { createAdminTransactionRouter } from '../payments/payment.route.js';
import type { PaymentHistoryServiceDependencies } from '../payments/paymentHistory.service.js';
import { createAdminTicketRouter } from '../support/support.route.js';
import type { SupportServiceDependencies } from '../support/support.service.js';
import { USER_ROLE } from '../users/user.constants.js';
import { createAdminController, type AdminControllerDependencies } from './admin.controller.js';
import {
  adminDoctorsQuerySchema,
  adminUsersQuerySchema,
  approveDoctorSchema,
  changeUserRoleSchema,
  rejectDoctorSchema,
  updateUserStatusSchema,
  verifyDoctorSchema,
} from './admin.validation.js';

export interface AdminRouterOptions {
  authenticateMiddleware?: RequestHandler;
  controllerDeps?: AdminControllerDependencies;
  departmentRouterOptions?: DepartmentRouterOptions;
  appointmentRouterOptions?: AppointmentRouterOptions;
  transactionHistoryServiceDeps?: PaymentHistoryServiceDependencies;
  analyticsServiceDeps?: AnalyticsServiceDependencies;
  ticketServiceDeps?: SupportServiceDependencies;
}

export function createAdminRouter(options: AdminRouterOptions = {}): Router {
  const router = Router();
  const authMiddleware = options.authenticateMiddleware ?? defaultAuthenticate;
  const controller = createAdminController(options.controllerDeps);

  router.use(authMiddleware, authorize(USER_ROLE.ADMIN));

  // User Governance
  router.get('/users', validateRequest({ query: adminUsersQuerySchema }), controller.listUsers);
  router.get('/users/:userId', controller.getUserDetails);
  router.patch(
    '/users/:userId/role',
    validateRequest(changeUserRoleSchema),
    controller.changeUserRole,
  );
  router.patch(
    '/users/:userId/status',
    validateRequest(updateUserStatusSchema),
    controller.updateUserStatus,
  );

  // Doctor Applications & Verification Governance
  router.get(
    '/doctors',
    validateRequest({ query: adminDoctorsQuerySchema }),
    controller.listDoctors,
  );
  router.get('/doctors/:doctorId', controller.getDoctorDetails);
  router.get('/doctors/:doctorId/documents/:documentId', controller.getCredentialDocument);
  router.patch(
    '/doctors/:doctorId/approve',
    validateRequest(approveDoctorSchema),
    controller.approveDoctor,
  );
  router.patch(
    '/doctors/:doctorId/reject',
    validateRequest(rejectDoctorSchema),
    controller.rejectDoctor,
  );
  router.patch(
    '/doctors/:doctorId/verify',
    validateRequest(verifyDoctorSchema),
    controller.verifyDoctor,
  );

  // Medical Department Governance
  router.use('/departments', createAdminDepartmentRouter(options.departmentRouterOptions));

  // Global Appointment Monitoring
  router.use('/appointments', createAdminAppointmentRouter(options.appointmentRouterOptions));

  // Financial Transaction Auditing
  router.use(
    '/transactions',
    createAdminTransactionRouter({ historyServiceDeps: options.transactionHistoryServiceDeps }),
  );

  // Platform-wide Analytics Aggregation
  router.use(
    '/analytics',
    createAdminAnalyticsRouter({ serviceDeps: options.analyticsServiceDeps }),
  );

  // Support Ticket Governance
  router.use('/tickets', createAdminTicketRouter({ serviceDeps: options.ticketServiceDeps }));

  return router;
}

export const adminRouter = createAdminRouter();
