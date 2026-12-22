import type { EventListParams } from '../api/events';
import { EVENT_SORTS, EVENT_STATUSES, type EventSort, type EventStatus } from '../api/types';
import { DEFAULT_SORT } from './eventQuery';

export const adminEventPath = (id: string) => `/admin/events/${encodeURIComponent(id)}`;

/** Rows are compact, so the admin list shows more per page than the guest grid. */
export const ADMIN_PAGE_SIZE = 20;

/** The admin list state. Like the guest list, it lives in the URL (shareable, back/forward work). */
export interface AdminEventQuery {
  q: string;
  /** '' = every status. */
  status: EventStatus | '';
  sort: EventSort;
  page: number;
}

const isStatus = (value: string): value is EventStatus =>
  (EVENT_STATUSES as readonly string[]).includes(value);
const isSort = (value: string): value is EventSort =>
  (EVENT_SORTS as readonly string[]).includes(value);

/** Unknown values fall back to defaults, so a hand-edited URL never produces a 400. */
export function parseAdminEventQuery(params: URLSearchParams): AdminEventQuery {
  const text = (key: string) => (params.get(key) ?? '').trim();
  const status = text('status');
  const sort = text('sort');
  const pageText = text('page');
  const page = /^\d+$/.test(pageText) ? Number(pageText) : 1;
  return {
    q: text('q'),
    status: isStatus(status) ? status : '',
    sort: isSort(sort) ? sort : DEFAULT_SORT,
    page: Number.isSafeInteger(page) && page >= 1 ? page : 1,
  };
}

export const emptyAdminQuery = () => parseAdminEventQuery(new URLSearchParams());

/** Defaults are left out to keep links short. */
export function adminEventsHref(query: AdminEventQuery): string {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.status) params.set('status', query.status);
  if (query.sort !== DEFAULT_SORT) params.set('sort', query.sort);
  if (query.page > 1) params.set('page', String(query.page));
  const search = params.toString();
  return search ? `/admin?${search}` : '/admin';
}

/**
 * GET /events/search without a status or date filter: for an admin that is every event, drafts and
 * past ones included (GET /events would be upcoming only).
 */
export function toAdminListParams(query: AdminEventQuery): EventListParams {
  const params: EventListParams = { page: query.page, pageSize: ADMIN_PAGE_SIZE };
  if (query.sort !== DEFAULT_SORT) params.sort = query.sort;
  if (query.q) params.name = query.q;
  if (query.status) params.status = query.status;
  return params;
}
