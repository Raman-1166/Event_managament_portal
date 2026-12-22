import { http } from './http';
import { toPage, type Page } from './pagination';
import type { BookingDto, EventCategory, EventDto, EventSort, EventStatus } from './types';

/** GET /events lists upcoming events only; /events/search has no date limit unless one is sent. */
export type EventListEndpoint = '/events' | '/events/search';

export interface EventListParams {
  page: number;
  pageSize: number;
  sort?: EventSort;
  /**
   * Without it, admins get every status (users always get PUBLISHED only). Users may only send
   * PUBLISHED: anything else is a 403.
   */
  status?: EventStatus;
  name?: string;
  venue?: string;
  category?: EventCategory;
  /** ISO instants. */
  dateFrom?: string;
  dateTo?: string;
  /** Minor units (paise). */
  minPrice?: number;
  maxPrice?: number;
}

export async function listEvents(
  endpoint: EventListEndpoint,
  params: EventListParams,
  signal?: AbortSignal,
): Promise<Page<EventDto>> {
  const response = await http.get<EventDto[]>(endpoint, { params, signal });
  return toPage(response.data, response.headers as Record<string, unknown>, params);
}

export async function getEvent(id: string, signal?: AbortSignal): Promise<EventDto> {
  const response = await http.get<EventDto>(`/events/${encodeURIComponent(id)}`, { signal });
  return response.data;
}

export interface BookingOutcome {
  booking: BookingDto;
  /** True when the server had already processed this Idempotency-Key and returned the same booking. */
  replayed: boolean;
}

/** One Idempotency-Key per booking attempt; re-send it unchanged only to retry that same attempt. */
export async function bookTickets(
  eventId: string,
  tickets: number,
  idempotencyKey: string,
): Promise<BookingOutcome> {
  const response = await http.post<BookingDto>(
    `/events/${encodeURIComponent(eventId)}/book`,
    { tickets },
    { headers: { 'Idempotency-Key': idempotencyKey } },
  );
  return { booking: response.data, replayed: response.headers['idempotent-replayed'] === 'true' };
}
