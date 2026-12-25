import path from 'node:path';

import { ERROR_CODES, UPLOAD_LIMITS } from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';

export type SupportedMimeType = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

const EXTENSION_TO_MIME: Record<string, SupportedMimeType> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
};

/**
 * Inspects file magic bytes to detect true binary format independent of untrusted client MIME headers.
 */
export function detectMagicByteMimeType(buffer: Buffer): SupportedMimeType | null {
  if (buffer.length < 4) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // PDF: %PDF-
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }

  return null;
}

export function sanitizeDisplayFileName(rawName: string): string {
  const base = path.basename(rawName || 'file');
  const cleaned = base.replace(/[^a-zA-Z0-9._\-\s()]/g, '_').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 120) : 'document';
}

export interface ValidatedUploadFile {
  buffer: Buffer;
  mimeType: SupportedMimeType;
  fileName: string;
  fileSize: number;
}

export function validateAvatarUploadFile(
  file: Express.Multer.File | undefined,
): ValidatedUploadFile {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw AppError.badRequest('Please select a valid profile image file.');
  }

  if (file.size > UPLOAD_LIMITS.AVATAR_MAX_BYTES) {
    throw new AppError(
      413,
      'Profile image exceeds the 5 MB maximum size limit.',
      ERROR_CODES.PAYLOAD_TOO_LARGE,
    );
  }

  const detectedMime = detectMagicByteMimeType(file.buffer);
  const allowedAvatarMimes: readonly string[] = UPLOAD_LIMITS.AVATAR_ALLOWED_MIME_TYPES;

  if (!detectedMime || !allowedAvatarMimes.includes(detectedMime)) {
    throw AppError.badRequest(
      'Unsupported image format. Only valid JPEG, PNG, or WebP images are allowed.',
      ERROR_CODES.VALIDATION_ERROR,
    );
  }

  const ext = path.extname(file.originalname || '').toLowerCase();
  if (ext && EXTENSION_TO_MIME[ext] && EXTENSION_TO_MIME[ext] !== detectedMime) {
    throw AppError.badRequest(
      'File extension does not match the actual image content.',
      ERROR_CODES.VALIDATION_ERROR,
    );
  }

  return {
    buffer: file.buffer,
    mimeType: detectedMime,
    fileName: sanitizeDisplayFileName(file.originalname),
    fileSize: file.buffer.length,
  };
}

export function validateCredentialUploadFile(
  file: Express.Multer.File | undefined,
): ValidatedUploadFile {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw AppError.badRequest('Please upload a valid medical credential file.');
  }

  if (file.size > UPLOAD_LIMITS.CREDENTIAL_DOCUMENT_MAX_BYTES) {
    throw new AppError(
      413,
      'Verification document exceeds the 10 MB maximum size limit.',
      ERROR_CODES.PAYLOAD_TOO_LARGE,
    );
  }

  const detectedMime = detectMagicByteMimeType(file.buffer);
  const allowedDocMimes: readonly string[] = UPLOAD_LIMITS.CREDENTIAL_ALLOWED_MIME_TYPES;

  if (!detectedMime || !allowedDocMimes.includes(detectedMime)) {
    throw new AppError(
      415,
      'Unsupported document format. Only valid PDF, JPEG, or PNG files are allowed.',
      ERROR_CODES.UNSUPPORTED_DOCUMENT_TYPE,
    );
  }

  const ext = path.extname(file.originalname || '').toLowerCase();
  if (ext && EXTENSION_TO_MIME[ext] && EXTENSION_TO_MIME[ext] !== detectedMime) {
    throw AppError.badRequest(
      'Document file extension does not match the actual file content.',
      ERROR_CODES.VALIDATION_ERROR,
    );
  }

  return {
    buffer: file.buffer,
    mimeType: detectedMime,
    fileName: sanitizeDisplayFileName(file.originalname),
    fileSize: file.buffer.length,
  };
}
