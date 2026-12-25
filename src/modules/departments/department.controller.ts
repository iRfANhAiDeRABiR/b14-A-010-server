import type { Request, Response } from 'express';

import { getValidatedData } from '../../middlewares/validateRequest.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import {
  createDepartmentService,
  type DepartmentServiceDependencies,
} from './department.service.js';
import type {
  AdminDepartmentsQueryInput,
  CreateDepartmentInput,
  UpdateDepartmentInput,
} from './department.validation.js';

export function createDepartmentController(deps: DepartmentServiceDependencies = {}) {
  const service = createDepartmentService(deps);

  return {
    getPublicDepartments: catchAsync(async (_req: Request, res: Response) => {
      const departments = await service.getPublicDepartments();
      sendResponse(res, {
        statusCode: 200,
        message: 'Medical departments retrieved successfully.',
        data: departments,
      });
    }),

    listAdminDepartments: catchAsync(async (_req: Request, res: Response) => {
      const { query } = getValidatedData<unknown, AdminDepartmentsQueryInput>(res);
      const result = await service.listAdminDepartments(query ?? { sort: 'name_asc' });
      sendResponse(res, {
        statusCode: 200,
        message: 'Admin medical departments retrieved successfully.',
        data: result.data,
        summary: result.summary,
      });
    }),

    createDepartment: catchAsync(async (req: Request, res: Response) => {
      const { body } = getValidatedData<CreateDepartmentInput>(res);
      const created = await service.createDepartment(body ?? (req.body as CreateDepartmentInput));
      sendResponse(res, {
        statusCode: 201,
        message: 'Medical department created successfully.',
        data: created,
      });
    }),

    updateDepartment: catchAsync(async (req: Request, res: Response) => {
      const departmentId = String(req.params.departmentId ?? '');
      const { body } = getValidatedData<UpdateDepartmentInput>(res);
      const updated = await service.updateDepartment(
        departmentId,
        body ?? (req.body as UpdateDepartmentInput),
      );
      sendResponse(res, {
        statusCode: 200,
        message: 'Medical department updated successfully.',
        data: updated,
      });
    }),

    deleteDepartment: catchAsync(async (req: Request, res: Response) => {
      const departmentId = String(req.params.departmentId ?? '');
      await service.deleteDepartment(departmentId);
      sendResponse(res, {
        statusCode: 200,
        message: 'Medical department deleted successfully.',
        data: null,
      });
    }),
  };
}
