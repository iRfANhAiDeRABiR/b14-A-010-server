import { ERROR_CODES } from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';
import type { SupportedMimeType } from './fileValidation.js';

export interface ImgBBUploadResult {
  url: string;
}

interface ImgBBApiPayload {
  success?: boolean;
  data?: {
    url?: string;
    display_url?: string;
  };
}

const IMGBB_UPLOAD_URL = 'https://api.imgbb.com/1/upload';
const IMGBB_TIMEOUT_MS = 15_000;

export async function uploadImageToImgBB(params: {
  buffer: Buffer;
  fileName: string;
  mimeType: SupportedMimeType;
  apiKey: string;
}): Promise<ImgBBUploadResult> {
  const cleanKey = params.apiKey.trim();
  if (!cleanKey) {
    throw new AppError(
      503,
      'Image upload service is currently not configured on the server.',
      ERROR_CODES.SERVICE_UNAVAILABLE,
    );
  }

  const formData = new FormData();
  formData.append('image', params.buffer.toString('base64'));
  formData.append('name', params.fileName.replace(/\.[^.]+$/, '').slice(0, 64));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), IMGBB_TIMEOUT_MS);

  try {
    const response = await fetch(`${IMGBB_UPLOAD_URL}?key=${encodeURIComponent(cleanKey)}`, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new AppError(
        502,
        'Unable to upload profile photo to image host. Please try again later.',
        ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }

    const payload = (await response.json()) as ImgBBApiPayload;
    const hostedUrl = payload.data?.display_url || payload.data?.url;

    if (!payload.success || !hostedUrl || !/^https:\/\/.+/i.test(hostedUrl)) {
      throw new AppError(
        502,
        'Image host returned an invalid upload confirmation.',
        ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }

    return { url: hostedUrl };
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    throw new AppError(
      503,
      'Profile image upload service is temporarily unavailable.',
      ERROR_CODES.SERVICE_UNAVAILABLE,
    );
  } finally {
    clearTimeout(timeout);
  }
}
