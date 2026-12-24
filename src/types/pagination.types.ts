export type SortOrder = 'asc' | 'desc';

export interface PaginationQueryOptions {
  page: number;
  limit: number;
  skip: number;
  sort?: string;
  order: SortOrder;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}
