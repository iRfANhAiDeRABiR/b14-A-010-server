import { PAGINATION_DEFAULTS } from '../constants/app.constants.js';
import type {
  PaginationMeta,
  PaginationQueryOptions,
  SortOrder,
} from '../types/pagination.types.js';

export interface ParsePaginationOptions {
  defaultLimit?: number;
  maxLimit?: number;
  allowedSortFields?: readonly string[];
  defaultSortField?: string;
  defaultOrder?: SortOrder;
}

function parsePositiveInteger(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 1 ? value : null;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      return null;
    }
    const parsed = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
  }

  return null;
}

function resolveSafeSortField(
  rawSort: unknown,
  allowedSortFields: readonly string[] | undefined,
  defaultSortField: string | undefined,
): string | undefined {
  if (typeof rawSort !== 'string' || !rawSort.trim()) {
    return defaultSortField;
  }

  const trimmed = rawSort.trim();
  // Never pass arbitrary MongoDB operators or unverified field paths
  if (trimmed.startsWith('$') || trimmed.includes('.')) {
    return defaultSortField;
  }

  if (!allowedSortFields || allowedSortFields.length === 0) {
    return defaultSortField;
  }

  return allowedSortFields.includes(trimmed) ? trimmed : defaultSortField;
}

export function parsePagination(
  rawQuery: Record<string, unknown>,
  options: ParsePaginationOptions = {},
): PaginationQueryOptions {
  const defaultLimit = options.defaultLimit ?? PAGINATION_DEFAULTS.DEFAULT_LIMIT;
  const maxLimit = options.maxLimit ?? PAGINATION_DEFAULTS.MAX_LIMIT;
  const defaultOrder = options.defaultOrder ?? PAGINATION_DEFAULTS.DEFAULT_SORT_ORDER;

  const page = parsePositiveInteger(rawQuery.page) ?? PAGINATION_DEFAULTS.DEFAULT_PAGE;
  const parsedLimit = parsePositiveInteger(rawQuery.limit) ?? defaultLimit;
  const limit = Math.min(Math.max(1, parsedLimit), maxLimit);
  const skip = (page - 1) * limit;

  const rawOrder =
    typeof rawQuery.order === 'string' ? rawQuery.order.trim().toLowerCase() : undefined;
  const order: SortOrder = rawOrder === 'asc' || rawOrder === 'desc' ? rawOrder : defaultOrder;

  const sort = resolveSafeSortField(
    rawQuery.sort,
    options.allowedSortFields,
    options.defaultSortField,
  );

  return {
    page,
    limit,
    skip,
    order,
    ...(sort ? { sort } : {}),
  };
}

export function buildPaginationMeta(params: {
  page: number;
  limit: number;
  total: number;
}): PaginationMeta {
  const safeTotal =
    Number.isFinite(params.total) && params.total >= 0 ? Math.floor(params.total) : 0;
  const safeLimit = Math.max(1, params.limit);
  const totalPages = safeTotal === 0 ? 0 : Math.ceil(safeTotal / safeLimit);
  const safePage = Math.max(1, params.page);

  return {
    page: safePage,
    limit: safeLimit,
    total: safeTotal,
    totalPages,
    hasNextPage: totalPages > 0 && safePage < totalPages,
    hasPrevPage: safePage > 1 && totalPages > 0,
  };
}
