import type { Response } from 'express';

import type { ApiResponse } from '../types/api.types.js';
import type { PaginationMeta } from '../types/pagination.types.js';

export interface SendResponseOptions<T> {
  statusCode?: number;
  success?: boolean;
  message: string;
  data: T;
  meta?: PaginationMeta;
}

export function sendResponse<T>(res: Response, options: SendResponseOptions<T>): Response {
  const { statusCode = 200, success = statusCode < 400, message, data, meta } = options;

  const payload: ApiResponse<T> = {
    success,
    message,
    data,
    ...(meta ? { meta } : {}),
  };

  return res.status(statusCode).json(payload);
}
