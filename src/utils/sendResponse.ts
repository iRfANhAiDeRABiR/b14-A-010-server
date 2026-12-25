import type { Response } from 'express';

import type { ApiResponse } from '../types/api.types.js';
import type { PaginationMeta } from '../types/pagination.types.js';

export interface SendResponseOptions<T, TSummary = unknown> {
  statusCode?: number;
  success?: boolean;
  message: string;
  data: T;
  meta?: PaginationMeta;
  summary?: TSummary;
}

export function sendResponse<T, TSummary = unknown>(
  res: Response,
  options: SendResponseOptions<T, TSummary>,
): Response {
  const { statusCode = 200, success = statusCode < 400, message, data, meta, summary } = options;

  const payload: ApiResponse<T, TSummary> = {
    success,
    message,
    data,
    ...(meta ? { meta } : {}),
    ...(summary !== undefined ? { summary } : {}),
  };

  return res.status(statusCode).json(payload);
}
