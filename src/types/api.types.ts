import type { PaginationMeta } from './pagination.types.js';

export interface ApiFieldError {
  field?: string;
  message: string;
}

export interface ApiResponse<T, TSummary = unknown> {
  success: boolean;
  message: string;
  data: T;
  meta?: PaginationMeta;
  summary?: TSummary;
}

export interface ApiErrorResponse {
  success: false;
  message: string;
  code?: string;
  errors?: ApiFieldError[];
}

export interface ValidatedRequestLocals<TBody = unknown, TQuery = unknown, TParams = unknown> {
  body?: TBody;
  query?: TQuery;
  params?: TParams;
}
