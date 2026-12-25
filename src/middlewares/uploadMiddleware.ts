import type { RequestHandler } from 'express';
import multer from 'multer';

import { UPLOAD_LIMITS } from '../constants/app.constants.js';

const memoryStorage = multer.memoryStorage();

export const avatarUploadMiddleware: RequestHandler = multer({
  storage: memoryStorage,
  limits: {
    fileSize: UPLOAD_LIMITS.AVATAR_MAX_BYTES,
    files: 1,
  },
}).single('avatar');

export const credentialDocumentUploadMiddleware: RequestHandler = multer({
  storage: memoryStorage,
  limits: {
    fileSize: UPLOAD_LIMITS.CREDENTIAL_DOCUMENT_MAX_BYTES,
    files: 1,
  },
}).single('document');

export const consultationAttachmentUploadMiddleware: RequestHandler = multer({
  storage: memoryStorage,
  limits: {
    fileSize: UPLOAD_LIMITS.CREDENTIAL_DOCUMENT_MAX_BYTES,
    files: 1,
  },
}).single('file');
