// Shapes of the Phase 2 backend responses (dates arrive as ISO strings, money as integer minor units).

export type Role = 'USER' | 'ORGANIZER' | 'ADMIN';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export const EVENT_CATEGORIES = ['concert', 'conference', 'sports', 'theatre'] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

/** DRAFT: hidden from guests. PUBLISHED: listed (bookable until it starts). COMPLETED: took place; final. */
export const EVENT_STATUSES = ['DRAFT', 'PUBLISHED', 'COMPLETED'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];
/** A new event starts as one of these (the backend defaults to PUBLISHED; the admin form to DRAFT). */
export type CreatableEventStatus = Exclude<EventStatus, 'COMPLETED'>;

export interface EventDto {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  dateTime: string;
  /** Minor units of `currency` (paise for INR). */
  ticketPrice: number;
  currency: string;
  seatsAvailable: number;
  totalSeats: number;
  /** Plain text: render as text, never as HTML. */
  description: string | null;
  /** https only (validated by the backend). */
  imageUrl: string | null;
  status: EventStatus;
  createdAt?: string;
  updatedAt?: string;
}

/** `-` prefix = descending. Default: dateTime. */
export const EVENT_SORTS = [
  'dateTime',
  '-dateTime',
  'ticketPrice',
  '-ticketPrice',
  'name',
  '-name',
  'createdAt',
  '-createdAt',
] as const;
export type EventSort = (typeof EVENT_SORTS)[number];

export type BookingStatus = 'CONFIRMED' | 'CANCELLED';

export interface BookingDto {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  totalPrice: number;
  bookedAt: string;
  status: BookingStatus;
  cancelledAt: string | null;
}

export type EventSummaryDto = Pick<
  EventDto,
  | 'id'
  | 'code'
  | 'name'
  | 'venue'
  | 'category'
  | 'dateTime'
  | 'ticketPrice'
  | 'currency'
  | 'imageUrl'
  | 'status'
>;

/** POST /bookings/:id/cancel */
export interface BookingWithEventDto extends BookingDto {
  event: EventSummaryDto;
}

/** GET /bookings/me item. `cancellableUntil` is the deadline for CONFIRMED bookings (it may be past), else null. */
export interface MyBookingDto extends BookingWithEventDto {
  cancellableUntil: string | null;
}
