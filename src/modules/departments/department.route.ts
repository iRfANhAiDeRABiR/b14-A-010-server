import { Router } from 'express';

import { validateRequest } from '../../middlewares/validateRequest.js';
import { createDepartmentController } from './department.controller.js';
import type { DepartmentServiceDependencies } from './department.service.js';
import {
  adminDepartmentsQuerySchema,
  createDepartmentSchema,
  updateDepartmentSchema,
} from './department.validation.js';

export interface DepartmentRouterOptions {
  serviceDeps?: DepartmentServiceDependencies;
}

export function createPublicDepartmentRouter(options: DepartmentRouterOptions = {}): Router {
  const router = Router();
  const controller = createDepartmentController(options.serviceDeps);

  router.get('/', controller.getPublicDepartments);

  return router;
}

export function createAdminDepartmentRouter(options: DepartmentRouterOptions = {}): Router {
  const router = Router();
  const controller = createDepartmentController(options.serviceDeps);

  router.get(
    '/',
    validateRequest({ query: adminDepartmentsQuerySchema }),
    controller.listAdminDepartments,
  );
  router.post('/', validateRequest(createDepartmentSchema), controller.createDepartment);
  router.patch(
    '/:departmentId',
    validateRequest(updateDepartmentSchema),
    controller.updateDepartment,
  );
  router.delete('/:departmentId', controller.deleteDepartment);

  return router;
}
