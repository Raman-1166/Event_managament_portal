import type { EventListEndpoint, EventListParams } from '../api/events';
import { EVENT_CATEGORIES, EVENT_SORTS, type EventCategory, type EventSort } from '../api/types';
import { parseDay, zonedDayEnd, zonedDayStart } from './zonedTime';

export const DEFAULT_SORT: EventSort = 'dateTime';

/** The events list state. It lives in the URL, so every view can be shared, bookmarked and restored. */
export interface EventQuery {
  q: string;
  venue: string;
  category: EventCategory | '';
  /** YYYY-MM-DD calendar days at the venue. */
  from: string;
  to: string;
  /** Rupees as typed ("499.50"). */
  min: string;
  max: string;
  sort: EventSort;
  page: number;
  includePast: boolean;
}

const RUPEES = /^\d{1,7}(\.\d{1,2})?$/;

const isCategory = (value: string): value is EventCategory =>
  (EVENT_CATEGORIES as readonly string[]).includes(value);
const isSort = (value: string): value is EventSort =>
  (EVENT_SORTS as readonly string[]).includes(value);

/** Unknown or malformed values fall back to defaults, so a hand-edited URL never produces a 400. */
export function parseEventQuery(params: URLSearchParams): EventQuery {
  const text = (key: string) => (params.get(key) ?? '').trim();
  const day = (key: string) => (parseDay(text(key)) ? text(key) : '');
  const price = (key: string) => (RUPEES.test(text(key)) ? text(key) : '');
  const category = text('category');
  const sort = text('sort');
  const pageText = text('page');
  const page = /^\d+$/.test(pageText) ? Number(pageText) : 1;

  return {
    q: text('q'),
    venue: text('venue'),
    category: isCategory(category) ? category : '',
    from: day('from'),
    to: day('to'),
    min: price('min'),
    max: price('max'),
    sort: isSort(sort) ? sort : DEFAULT_SORT,
    page: Number.isSafeInteger(page) && page >= 1 ? page : 1,
    includePast: text('past') === '1',
  };
}

export function emptyQuery(): EventQuery {
  return parseEventQuery(new URLSearchParams());
}

/** Defaults are left out to keep URLs short. */
export function toSearchParams(query: EventQuery): URLSearchParams {
  const params = new URLSearchParams();
  const set = (key: string, value: string) => {
    if (value) params.set(key, value);
  };
  set('q', query.q);
  set('venue', query.venue);
  set('category', query.category);
  set('from', query.from);
  set('to', query.to);
  set('min', query.min);
  set('max', query.max);
  if (query.includePast) params.set('past', '1');
  if (query.sort !== DEFAULT_SORT) params.set('sort', query.sort);
  if (query.page > 1) params.set('page', String(query.page));
  return params;
}

export function hasSearchFilters(query: EventQuery): boolean {
  return Boolean(
    query.q ||
    query.venue ||
    query.category ||
    query.from ||
    query.to ||
    query.min ||
    query.max ||
    query.includePast,
  );
}

/** Filters that live behind "More filters" (for its badge). */
export function activeFilterCount(query: EventQuery): number {
  return [query.venue, query.from, query.to, query.min, query.max, query.includePast].filter(
    Boolean,
  ).length;
}

const toPaise = (rupees: string) => Math.round(Number(rupees) * 100);

interface ApiRequestOptions {
  now: Date;
  timeZone: string;
  pageSize: number;
}

/**
 * No filters: GET /events (upcoming only). With filters: GET /events/search, which has no date limit,
 * so the UI sends dateFrom = now unless the user picked a start date or "Include past events".
 */
export function toApiRequest(
  query: EventQuery,
  { now, timeZone, pageSize }: ApiRequestOptions,
): { endpoint: EventListEndpoint; params: EventListParams } {
  // Explicit PUBLISHED: for an admin the backend would otherwise include drafts in the guest list.
  const params: EventListParams = { page: query.page, pageSize, status: 'PUBLISHED' };
  if (query.sort !== DEFAULT_SORT) params.sort = query.sort;
  if (!hasSearchFilters(query)) return { endpoint: '/events', params };

  if (query.q) params.name = query.q;
  if (query.venue) params.venue = query.venue;
  if (query.category) params.category = query.category;

  const from = query.from ? zonedDayStart(query.from, timeZone) : null;
  const to = query.to ? zonedDayEnd(query.to, timeZone) : null;
  if (from) params.dateFrom = from;
  else if (!query.includePast) params.dateFrom = now.toISOString();
  if (to) params.dateTo = to;

  if (query.min) params.minPrice = toPaise(query.min);
  if (query.max) params.maxPrice = toPaise(query.max);
  return { endpoint: '/events/search', params };
}

export type FilterErrors = Partial<Record<'min' | 'max' | 'from' | 'to', string>>;

export function validateFilters(draft: EventQuery): FilterErrors {
  const errors: FilterErrors = {};
  for (const key of ['min', 'max'] as const) {
    if (draft[key] && !RUPEES.test(draft[key].trim()))
      errors[key] = 'Enter an amount in rupees, like 500.';
  }
  if (
    !errors.min &&
    !errors.max &&
    draft.min &&
    draft.max &&
    Number(draft.max) < Number(draft.min)
  ) {
    errors.max = 'Max price must be at least the min price.';
  }
  if (draft.from && draft.to && draft.to < draft.from) {
    errors.to = 'The end date must be on or after the start date.';
  }
  return errors;
}
