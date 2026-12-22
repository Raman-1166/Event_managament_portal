export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function readCount(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}

/**
 * The list endpoints return a plain array; the totals come in X-Total-Count, X-Page, X-Page-Size and
 * X-Total-Pages (exposed to CORS by the backend; axios lower-cases header names).
 */
export function toPage<T>(
  items: T[],
  headers: Record<string, unknown>,
  requested: { page: number; pageSize: number },
): Page<T> {
  const total = readCount(headers['x-total-count']) ?? items.length;
  const page = readCount(headers['x-page']) || requested.page;
  const pageSize = readCount(headers['x-page-size']) || requested.pageSize;
  const totalPages = readCount(headers['x-total-pages']) ?? Math.ceil(total / pageSize);
  return { items, total, page, pageSize, totalPages };
}
