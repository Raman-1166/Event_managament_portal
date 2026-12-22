import { HttpResponse } from 'msw';
import type { AuthUser, BookingDto, EventDto, MyBookingDto } from '../api/types';

/** Fixed "now" for page tests: Fri 15 Jan 2027, 10:00 IST. */
export const NOW = new Date('2027-01-15T04:30:00.000Z');

const DAY = 24 * 60 * 60 * 1000;
export const daysFromNow = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString();

let seq = 0;
const nextId = (prefix: string) => {
  seq += 1;
  return `${prefix}-${String(seq).padStart(4, '0')}-0000-4000-8000-000000000000`;
};

export function makeUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 'user-1',
    name: 'Asha Verma',
    email: 'asha@example.com',
    role: 'USER',
    ...overrides,
  };
}

export function makeAdmin(overrides: Partial<AuthUser> = {}): AuthUser {
  return makeUser({
    id: 'admin-1',
    name: 'Meera Nair',
    email: 'meera@example.com',
    role: 'ADMIN',
    ...overrides,
  });
}

const base64Url = (value: object) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** An unsigned JWT-shaped token: the frontend only reads `exp`; the server verifies signatures. */
export function makeToken(
  user: AuthUser = makeUser(),
  { expiresInSeconds = 3600, jti = Math.random().toString(36).slice(2) } = {},
): string {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    iat: now,
    exp: now + expiresInSeconds,
    jti,
  };
  return `${base64Url({ alg: 'HS256', typ: 'JWT' })}.${base64Url(payload)}.signature`;
}

export function makeEvent(overrides: Partial<EventDto> = {}): EventDto {
  const id = overrides.id ?? nextId('evt');
  return {
    id,
    code: `EVT-${id.slice(4, 8)}`,
    name: 'Raipur Jazz Night',
    venue: 'Pandit Deendayal Upadhyay Auditorium, Raipur',
    category: 'concert',
    dateTime: '2027-02-13T14:00:00.000Z', // Sat 13 Feb 2027, 7:30 pm IST
    ticketPrice: 149_900,
    currency: 'INR',
    seatsAvailable: 120,
    totalSeats: 200,
    description: null,
    imageUrl: null,
    status: 'PUBLISHED',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

export function makeBooking(overrides: Partial<BookingDto> = {}): BookingDto {
  return {
    id: nextId('bkg'),
    userId: 'user-1',
    eventId: 'evt-1',
    tickets: 2,
    totalPrice: 299_800,
    bookedAt: '2027-01-10T06:00:00.000Z',
    status: 'CONFIRMED',
    cancelledAt: null,
    ...overrides,
  };
}

export function makeMyBooking(
  overrides: Partial<MyBookingDto> = {},
  event: Partial<EventDto> = {},
): MyBookingDto {
  const e = makeEvent(event);
  const booking = makeBooking({ eventId: e.id, ...overrides });
  return {
    ...booking,
    event: {
      id: e.id,
      code: e.code,
      name: e.name,
      venue: e.venue,
      category: e.category,
      dateTime: e.dateTime,
      ticketPrice: e.ticketPrice,
      currency: e.currency,
      imageUrl: e.imageUrl,
      status: e.status,
    },
    cancellableUntil:
      booking.status === 'CONFIRMED'
        ? new Date(new Date(e.dateTime).getTime() - DAY).toISOString()
        : null,
    ...('cancellableUntil' in overrides ? { cancellableUntil: overrides.cancellableUntil } : {}),
  };
}

/** A list response exactly like the backend's: array body + pagination headers. */
export function pageResponse<T>(
  items: T[],
  {
    page = 1,
    pageSize = 12,
    total = items.length,
  }: { page?: number; pageSize?: number; total?: number } = {},
) {
  return HttpResponse.json(items, {
    headers: {
      'X-Total-Count': String(total),
      'X-Page': String(page),
      'X-Page-Size': String(pageSize),
      'X-Total-Pages': String(Math.ceil(total / pageSize)),
    },
  });
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  details?: { path: string; message: string }[],
) {
  return HttpResponse.json(
    { error: { code, message, ...(details ? { details } : {}) } },
    { status },
  );
}
