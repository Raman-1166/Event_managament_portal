import { http } from './http';
import type { CreatableEventStatus, EventCategory, EventDto, EventStatus } from './types';

/** Admin-only endpoints (the backend answers 403 for everyone else). Money in paise, dates as ISO. */

interface EventFields {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  dateTime: string;
  ticketPrice: number;
  /** null = no description / no image. */
  description: string | null;
  imageUrl: string | null;
}

export interface CreateEventInput extends EventFields {
  /** The initial capacity: a new event starts with totalSeats = seatsAvailable. */
  seatsAvailable: number;
  status: CreatableEventStatus;
}

/**
 * Only the fields to change. Capacity changes through `totalSeats` (never seatsAvailable, which
 * bookings own); status has its own endpoint.
 */
export type UpdateEventInput = Partial<EventFields & { totalSeats: number }>;

const eventPath = (id: string) => `/events/${encodeURIComponent(id)}`;

export async function createEvent(input: CreateEventInput): Promise<EventDto> {
  return (await http.post<EventDto>('/events', input)).data;
}

export async function updateEvent(id: string, changes: UpdateEventInput): Promise<EventDto> {
  return (await http.put<EventDto>(eventPath(id), changes)).data;
}

/** DRAFT -> PUBLISHED -> COMPLETED (rules: lib/eventAdmin.ts mirrors them; the server enforces them). */
export async function setEventStatus(id: string, status: EventStatus): Promise<EventDto> {
  return (await http.put<EventDto>(`${eventPath(id)}/status`, { status })).data;
}

export async function addSeats(id: string, seats: number): Promise<EventDto> {
  return (await http.post<EventDto>(`${eventPath(id)}/add-seats`, { seats })).data;
}

/** 409 when the event has any booking (cancelled ones included). */
export async function deleteEvent(id: string): Promise<void> {
  await http.delete(eventPath(id));
}
