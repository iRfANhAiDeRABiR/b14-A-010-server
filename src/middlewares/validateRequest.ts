import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';

import type { ValidatedRequestLocals } from '../types/api.types.js';

export interface RequestValidationSchemas<
  TBody extends z.ZodType = z.ZodType,
  TQuery extends z.ZodType = z.ZodType,
  TParams extends z.ZodType = z.ZodType,
> {
  body?: TBody;
  query?: TQuery;
  params?: TParams;
}

function isZodSchema(value: unknown): value is z.ZodType {
  return value instanceof z.ZodType;
}

/**
 * Validates incoming request body, query, and params via Zod without mutating
 * read-only Express v5 `req.query` getters. Stores parsed outputs in `res.locals.validated`.
 */
export function validateRequest(
  schemaOrConfig: z.ZodType | RequestValidationSchemas,
): RequestHandler {
  const schemas: RequestValidationSchemas = isZodSchema(schemaOrConfig)
    ? { body: schemaOrConfig }
    : schemaOrConfig;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const validated: ValidatedRequestLocals = {};

      if (schemas.params) {
        validated.params = await schemas.params.parseAsync(req.params);
      }

      if (schemas.query) {
        validated.query = await schemas.query.parseAsync(req.query);
      }

      if (schemas.body) {
        const parsedBody = await schemas.body.parseAsync(req.body);
        validated.body = parsedBody;
        req.body = parsedBody;
      }

      res.locals.validated = validated;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function getValidatedData<TBody = unknown, TQuery = unknown, TParams = unknown>(
  res: Response,
): ValidatedRequestLocals<TBody, TQuery, TParams> {
  return (res.locals.validated as ValidatedRequestLocals<TBody, TQuery, TParams>) ?? {};
}
