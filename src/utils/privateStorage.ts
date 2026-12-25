import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { ERROR_CODES } from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';
import type { SupportedMimeType } from './fileValidation.js';

const MIME_TO_SAFE_EXT: Record<SupportedMimeType, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export interface PrivateStorageProvider {
  saveDocument(params: {
    buffer: Buffer;
    mimeType: SupportedMimeType;
  }): Promise<{ storageKey: string }>;
  readDocument(storageKey: string): Promise<Buffer>;
  deleteDocument(storageKey: string): Promise<void>;
}

function resolveContainedPath(baseDir: string, storageKey: string): string {
  const safeKey = path.basename(storageKey);
  if (!safeKey || safeKey !== storageKey || !/^[a-zA-Z0-9._-]+$/.test(safeKey)) {
    throw AppError.badRequest('Invalid credential storage reference.');
  }

  const root = path.resolve(baseDir);
  const fullPath = path.resolve(root, safeKey);
  if (!fullPath.startsWith(`${root}${path.sep}`)) {
    throw AppError.forbidden('Access to the requested file path is forbidden.');
  }

  return fullPath;
}

export function createDiskPrivateStorage(getBaseDir: () => string): PrivateStorageProvider {
  return {
    async saveDocument({ buffer, mimeType }) {
      const baseDir = getBaseDir();
      await fs.mkdir(baseDir, { recursive: true });

      const ext = MIME_TO_SAFE_EXT[mimeType] ?? '.bin';
      const storageKey = `${crypto.randomUUID()}${ext}`;
      const targetPath = resolveContainedPath(baseDir, storageKey);

      await fs.writeFile(targetPath, buffer, { mode: 0o600 });
      return { storageKey };
    },

    async readDocument(storageKey) {
      const targetPath = resolveContainedPath(getBaseDir(), storageKey);
      try {
        return await fs.readFile(targetPath);
      } catch {
        throw AppError.notFound(
          'The requested credential file could not be located in private storage.',
          ERROR_CODES.NOT_FOUND,
        );
      }
    },

    async deleteDocument(storageKey) {
      const targetPath = resolveContainedPath(getBaseDir(), storageKey);
      await fs.rm(targetPath, { force: true });
    },
  };
}
