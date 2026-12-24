import { ERROR_CODES, type AppErrorCode } from '../constants/app.constants.js';
import type { ApiFieldError } from '../types/api.types.js';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: AppErrorCode | string;
  public readonly errors?: ApiFieldError[];
  public readonly isOperational: boolean;

  constructor(
    statusCode: number,
    message: string,
    code: AppErrorCode | string = ERROR_CODES.INTERNAL_ERROR,
    errors?: ApiFieldError[],
    isOperational = true,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.errors = errors;
    this.isOperational = isOperational;
    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(
    message: string,
    code: AppErrorCode | string = ERROR_CODES.VALIDATION_ERROR,
    errors?: ApiFieldError[],
  ): AppError {
    return new AppError(400, message, code, errors);
  }

  static unauthorized(message = 'Authentication is required.'): AppError {
    return new AppError(401, message, ERROR_CODES.UNAUTHORIZED);
  }

  static forbidden(message = 'You do not have permission to perform this action.'): AppError {
    return new AppError(403, message, ERROR_CODES.FORBIDDEN);
  }

  static notFound(
    message = 'Requested resource could not be found.',
    code: AppErrorCode | string = ERROR_CODES.NOT_FOUND,
  ): AppError {
    return new AppError(404, message, code);
  }

  static conflict(
    message = 'Request conflicts with existing data.',
    code: AppErrorCode | string = ERROR_CODES.DUPLICATE_RESOURCE,
  ): AppError {
    return new AppError(409, message, code);
  }

  static serviceUnavailable(message = 'Service temporarily unavailable.'): AppError {
    return new AppError(503, message, ERROR_CODES.DATABASE_UNAVAILABLE);
  }
}
