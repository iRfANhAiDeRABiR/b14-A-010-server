import { describe, expect, it } from 'vitest';

import { buildPaginationMeta, parsePagination } from '../src/utils/pagination.js';

describe('Pagination & Safe Sort Utilities', () => {
  it('applies default page = 1, limit = 10, skip = 0, and order = desc', () => {
    expect(parsePagination({})).toEqual({
      page: 1,
      limit: 10,
      skip: 0,
      order: 'desc',
    });
  });

  it('calculates exact skip values and caps excessive limits at maxLimit (100)', () => {
    expect(parsePagination({ page: '3', limit: '10', order: 'asc' })).toEqual({
      page: 3,
      limit: 10,
      skip: 20,
      order: 'asc',
    });

    expect(parsePagination({ page: '2', limit: '5000' })).toEqual({
      page: 2,
      limit: 100,
      skip: 100,
      order: 'desc',
    });
  });

  it('falls back safely for invalid, zero, negative, or fractional page and limit inputs', () => {
    expect(parsePagination({ page: '-5', limit: '0' })).toEqual({
      page: 1,
      limit: 10,
      skip: 0,
      order: 'desc',
    });

    expect(parsePagination({ page: '2.5', limit: 'abc' })).toEqual({
      page: 1,
      limit: 10,
      skip: 0,
      order: 'desc',
    });
  });

  it('enforces an explicit sort allowlist and ignores injection-like operators', () => {
    const allowed = ['consultationFee', 'averageRating', 'createdAt'] as const;

    expect(
      parsePagination(
        { sort: 'consultationFee', order: 'asc' },
        { allowedSortFields: allowed, defaultSortField: 'createdAt' },
      ).sort,
    ).toBe('consultationFee');

    expect(
      parsePagination(
        { sort: '$where' },
        { allowedSortFields: allowed, defaultSortField: 'createdAt' },
      ).sort,
    ).toBe('createdAt');
  });

  it('builds accurate pagination metadata for populated and empty result sets', () => {
    expect(buildPaginationMeta({ page: 3, limit: 10, total: 125 })).toEqual({
      page: 3,
      limit: 10,
      total: 125,
      totalPages: 13,
      hasNextPage: true,
      hasPrevPage: true,
    });

    expect(buildPaginationMeta({ page: 1, limit: 10, total: 0 })).toEqual({
      page: 1,
      limit: 10,
      total: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPrevPage: false,
    });
  });
});
