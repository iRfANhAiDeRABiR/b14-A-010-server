import { ZodError } from 'zod';

import { ERROR_CODES } from '../constants/app.constants.js';
import type { ApiErrorResponse, ApiFieldError } from '../types/api.types.js';
import { AppError } from './AppError.js';

export interface NormalizedErrorResult {
  statusCode: number;
  body: ApiErrorResponse;
  isOperational: boolean;
}

interface ErrorLike {
  name?: string;
  message?: string;
  statusCode?: number;
  status?: number;
  code?: string | number;
  type?: string;
  errors?: Record<string, { message?: string }>;
}

function isObject(value: unknown): value is ErrorLike {
  return typeof value === 'object' && value !== null;
}

function isMalformedJsonError(value: unknown): boolean {
  if (!(value instanceof SyntaxError)) {
    return false;
  }
  const record = value as SyntaxError & ErrorLike;
  return record.status === 400 || record.type === 'entity.parse.failed';
}

function mapZodIssues(error: ZodError): ApiFieldError[] {
  return error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.map(String).join('.') : undefined,
    message: issue.message,
  }));
}

export function normalizeError(
  err: unknown,
  options: { isProduction: boolean },
): NormalizedErrorResult {
  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      isOperational: err.isOperational,
      body: {
        success: false,
        message: err.message,
        code: err.code,
        ...(err.errors && err.errors.length > 0 ? { errors: err.errors } : {}),
      },
    };
  }

  if (err instanceof ZodError) {
    return {
      statusCode: 400,
      isOperational: true,
      body: {
        success: false,
        message: 'Validation failed. Please review the submitted fields.',
        code: ERROR_CODES.VALIDATION_ERROR,
        errors: mapZodIssues(err),
      },
    };
  }

  // Malformed JSON payload from express.json()
  if (isMalformedJsonError(err)) {
    return {
      statusCode: 400,
      isOperational: true,
      body: {
        success: false,
        message: 'Malformed JSON in request body.',
        code: ERROR_CODES.INVALID_JSON,
      },
    };
  }

  if (isObject(err)) {
    // Multer multipart upload errors
    if (err.name === 'MulterError') {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return {
          statusCode: 413,
          isOperational: true,
          body: {
            success: false,
            message: 'Uploaded file exceeds the maximum allowed size limit.',
            code: ERROR_CODES.PAYLOAD_TOO_LARGE,
          },
        };
      }

      return {
        statusCode: 400,
        isOperational: true,
        body: {
          success: false,
          message: 'Invalid file upload request. Please verify the file field and format.',
          code: ERROR_CODES.VALIDATION_ERROR,
        },
      };
    }

    // Express / body-parser oversized request body
    if (err.type === 'entity.too.large' || err.statusCode === 413 || err.status === 413) {
      return {
        statusCode: 413,
        isOperational: true,
        body: {
          success: false,
          message: 'Request payload exceeds the allowed size limit.',
          code: ERROR_CODES.PAYLOAD_TOO_LARGE,
        },
      };
    }

    // MongoDB duplicate key error (E11000) — never echo conflicting secret/value
    if (err.code === 11000) {
      return {
        statusCode: 409,
        isOperational: true,
        body: {
          success: false,
          message: 'A record with matching unique details already exists.',
          code: ERROR_CODES.DUPLICATE_RESOURCE,
        },
      };
    }

    // Mongoose CastError (e.g., invalid ObjectId)
    if (err.name === 'CastError') {
      return {
        statusCode: 400,
        isOperational: true,
        body: {
          success: false,
          message: 'The provided identifier format is invalid.',
          code: ERROR_CODES.INVALID_IDENTIFIER,
        },
      };
    }

    // Mongoose Schema ValidationError
    if (err.name === 'ValidationError' && err.errors && typeof err.errors === 'object') {
      const fieldErrors: ApiFieldError[] = Object.entries(err.errors).map(([field, detail]) => {
        const msg =
          isObject(detail) && typeof detail.message === 'string'
            ? detail.message
            : 'Invalid value.';
        return { field, message: msg };
      });

      return {
        statusCode: 400,
        isOperational: true,
        body: {
          success: false,
          message: 'Validation failed.',
          code: ERROR_CODES.VALIDATION_ERROR,
          errors: fieldErrors,
        },
      };
    }

    // Mongoose / MongoDB network or availability interruption
    if (
      err.name === 'MongooseServerSelectionError' ||
      err.name === 'MongoNetworkError' ||
      err.name === 'MongoNotConnectedError'
    ) {
      return {
        statusCode: 503,
        isOperational: true,
        body: {
          success: false,
          message: 'Database service is temporarily unavailable.',
          code: ERROR_CODES.DATABASE_UNAVAILABLE,
        },
      };
    }
  }

  const fallbackMessage = options.isProduction
    ? 'An internal server error occurred.'
    : err instanceof Error && err.message
      ? err.message
      : 'An internal server error occurred.';

  return {
    statusCode: 500,
    isOperational: false,
    body: {
      success: false,
      message: fallbackMessage,
      code: ERROR_CODES.INTERNAL_ERROR,
    },
  };
}
