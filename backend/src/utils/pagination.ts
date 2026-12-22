import type { Request, Response } from 'express';
import { z } from 'zod';

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;
const MAX_PAGE = 1_000_000;

/** Response headers that browsers may read cross-origin (wire into `cors({ exposedHeaders })`). */
export const PAGINATION_HEADERS = ['X-Total-Count', 'X-Page', 'X-Page-Size', 'X-Total-Pages', 'Link'];

export interface PageRequest {
  /** 1-based page number. */
  page: number;
  pageSize: number;
}

export interface Page<T> {
  items: T[];
  total: number;
}

const pageQuerySchema = z.object({
  page: z.coerce
    .number()
    .int('page must be a whole number')
    .min(1, 'page must be at least 1')
    .max(MAX_PAGE, `page must be at most ${MAX_PAGE}`)
    .default(1),
  pageSize: z.coerce
    .number()
    .int('pageSize must be a whole number')
    .min(1, 'pageSize must be at least 1')
    .max(MAX_PAGE_SIZE, `pageSize must be at most ${MAX_PAGE_SIZE}`)
    .default(DEFAULT_PAGE_SIZE),
});

/** Reads `?page=&pageSize=` (defaults 1 and 20, max page size 100). Throws ZodError -> 400. */
export function parsePageQuery(query: Record<string, unknown>): PageRequest {
  return pageQuerySchema.parse({ page: query.page, pageSize: query.pageSize });
}

/**
 * Separates the pagination keys from the remaining query so a `.strict()` filter schema never sees
 * `page` / `pageSize` as unknown keys.
 */
export function splitPageQuery(query: Record<string, unknown>): {
  page: PageRequest;
  filters: Record<string, unknown>;
} {
  const filters = { ...query };
  delete filters.page;
  delete filters.pageSize;
  return { page: parsePageQuery(query), filters };
}

export function toSkipTake({ page, pageSize }: PageRequest): { skip: number; take: number } {
  return { skip: (page - 1) * pageSize, take: pageSize };
}

function pageHref(req: Request, page: number, pageSize: number): string {
  const url = new URL(req.originalUrl, 'http://placeholder.invalid');
  url.searchParams.set('page', String(page));
  url.searchParams.set('pageSize', String(pageSize));
  return `${url.pathname}${url.search}`; // relative reference: correct behind any proxy/host
}

/**
 * Pagination metadata travels in headers so the JSON body stays a plain array (backward compatible
 * with the existing frontend and tests). `Link` follows RFC 8288.
 */
export function setPaginationHeaders(req: Request, res: Response, request: PageRequest, total: number): void {
  const { page, pageSize } = request;
  const totalPages = Math.ceil(total / pageSize);
  const lastPage = Math.max(totalPages, 1);

  const links = [`<${pageHref(req, 1, pageSize)}>; rel="first"`];
  if (page > 1) links.push(`<${pageHref(req, Math.min(page - 1, lastPage), pageSize)}>; rel="prev"`);
  if (page < totalPages) links.push(`<${pageHref(req, page + 1, pageSize)}>; rel="next"`);
  links.push(`<${pageHref(req, lastPage, pageSize)}>; rel="last"`);

  res.set({
    'X-Total-Count': String(total),
    'X-Page': String(page),
    'X-Page-Size': String(pageSize),
    'X-Total-Pages': String(totalPages),
    Link: links.join(', '),
  });
}
