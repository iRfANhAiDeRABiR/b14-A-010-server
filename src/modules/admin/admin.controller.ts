import type { Request, Response } from 'express';

import { ERROR_CODES } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import { getValidatedData } from '../../middlewares/validateRequest.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendResponse } from '../../utils/sendResponse.js';
import type {
  AdminDoctorsQueryInput,
  AdminUsersQueryInput,
  ApproveDoctorInput,
  ChangeUserRoleInput,
  RejectDoctorInput,
  UpdateUserStatusInput,
  VerifyDoctorInput,
} from './admin.validation.js';
import {
  createAdminDoctorsService,
  type AdminDoctorsServiceDependencies,
} from './adminDoctors.service.js';
import {
  createAdminUsersService,
  type AdminUsersServiceDependencies,
} from './adminUsers.service.js';

export interface AdminControllerDependencies {
  usersServiceDeps?: AdminUsersServiceDependencies;
  doctorsServiceDeps?: AdminDoctorsServiceDependencies;
}

function getAuthenticatedAdminId(req: Request): string {
  if (!req.user?.id) {
    throw new AppError(401, 'Authentication required.', ERROR_CODES.SESSION_EXPIRED);
  }
  return req.user.id;
}

function sanitizeContentDispositionFilename(rawName: string): string {
  return rawName.replace(/["\\\r\n;]/g, '_').slice(0, 120) || 'credential-document';
}

export function createAdminController(deps: AdminControllerDependencies = {}) {
  const usersService = createAdminUsersService(deps.usersServiceDeps);
  const doctorsService = createAdminDoctorsService(deps.doctorsServiceDeps);

  return {
    // ── User Governance ──
    listUsers: catchAsync(async (_req: Request, res: Response) => {
      const { query } = getValidatedData<unknown, AdminUsersQueryInput>(res);
      const result = await usersService.listUsers(query ?? { page: 1, limit: 10, sort: 'newest' });

      sendResponse(res, {
        statusCode: 200,
        message: 'Platform users retrieved successfully.',
        data: result.data,
        meta: result.meta,
        summary: result.summary,
      });
    }),

    getUserDetails: catchAsync(async (req: Request, res: Response) => {
      const userId = String(req.params.userId ?? '');
      const details = await usersService.getUserDetails(userId);

      sendResponse(res, {
        statusCode: 200,
        message: 'User details retrieved successfully.',
        data: details,
      });
    }),

    changeUserRole: catchAsync(async (req: Request, res: Response) => {
      const actorAdminId = getAuthenticatedAdminId(req);
      const userId = String(req.params.userId ?? '');
      const { body } = getValidatedData<ChangeUserRoleInput>(res);
      const updated = await usersService.changeUserRole(
        actorAdminId,
        userId,
        body ?? (req.body as ChangeUserRoleInput),
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'User role updated successfully.',
        data: updated,
      });
    }),

    updateUserStatus: catchAsync(async (req: Request, res: Response) => {
      const actorAdminId = getAuthenticatedAdminId(req);
      const userId = String(req.params.userId ?? '');
      const { body } = getValidatedData<UpdateUserStatusInput>(res);
      const payload = body ?? (req.body as UpdateUserStatusInput);
      const updated = await usersService.updateUserStatus(actorAdminId, userId, payload);

      sendResponse(res, {
        statusCode: 200,
        message:
          payload.status === 'suspended'
            ? 'User account suspended successfully.'
            : 'User account reactivated successfully.',
        data: updated,
      });
    }),

    // ── Doctor Verification & Application Governance ──
    listDoctors: catchAsync(async (_req: Request, res: Response) => {
      const { query } = getValidatedData<unknown, AdminDoctorsQueryInput>(res);
      const result = await doctorsService.listDoctors(
        query ?? { page: 1, limit: 10, sort: 'newest' },
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Specialist applications retrieved successfully.',
        data: result.data,
        meta: result.meta,
        summary: result.summary,
      });
    }),

    getDoctorDetails: catchAsync(async (req: Request, res: Response) => {
      const doctorId = String(req.params.doctorId ?? '');
      const details = await doctorsService.getDoctorDetails(doctorId);

      sendResponse(res, {
        statusCode: 200,
        message: 'Specialist application details retrieved successfully.',
        data: details,
      });
    }),

    getCredentialDocument: catchAsync(async (req: Request, res: Response) => {
      const doctorId = String(req.params.doctorId ?? '');
      const documentId = String(req.params.documentId ?? '');
      const result = await doctorsService.getCredentialDocumentStream(doctorId, documentId);

      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Length', String(result.fileSize));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${sanitizeContentDispositionFilename(result.fileName)}"`,
      );
      res.status(200).send(result.buffer);
    }),

    approveDoctor: catchAsync(async (req: Request, res: Response) => {
      const actorAdminId = getAuthenticatedAdminId(req);
      const doctorId = String(req.params.doctorId ?? '');
      const { body } = getValidatedData<ApproveDoctorInput>(res);
      const updated = await doctorsService.approveDoctor(
        doctorId,
        actorAdminId,
        body ?? (req.body as ApproveDoctorInput),
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Specialist application approved successfully.',
        data: updated,
      });
    }),

    rejectDoctor: catchAsync(async (req: Request, res: Response) => {
      const actorAdminId = getAuthenticatedAdminId(req);
      const doctorId = String(req.params.doctorId ?? '');
      const { body } = getValidatedData<RejectDoctorInput>(res);
      const updated = await doctorsService.rejectDoctor(
        doctorId,
        actorAdminId,
        body ?? (req.body as RejectDoctorInput),
      );

      sendResponse(res, {
        statusCode: 200,
        message: 'Specialist application rejected with feedback.',
        data: updated,
      });
    }),

    verifyDoctor: catchAsync(async (req: Request, res: Response) => {
      const doctorId = String(req.params.doctorId ?? '');
      const { body } = getValidatedData<VerifyDoctorInput>(res);
      const payload = body ?? (req.body as VerifyDoctorInput);
      const updated = await doctorsService.verifyDoctor(doctorId, payload);

      sendResponse(res, {
        statusCode: 200,
        message: payload.isVerified
          ? 'Specialist verification badge granted successfully.'
          : 'Specialist verification badge revoked successfully.',
        data: updated,
      });
    }),
  };
}
