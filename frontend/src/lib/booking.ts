import type { EventDto, MyBookingDto } from '../api/types';

/** Backend rule (phase 2): at most 10 tickets per booking. */
export const MAX_TICKETS_PER_BOOKING = 10;

export type ClosedReason = 'ended' | 'started' | 'sold-out' | 'not-open';

export type Bookability =
  { bookable: true; maxTickets: number } | { bookable: false; reason: ClosedReason };

/** For the UI only. The server re-checks everything and has the final word. */
export function getBookability(event: EventDto, now: Date): Bookability {
  if (event.status === 'COMPLETED') return { bookable: false, reason: 'ended' };
  if (new Date(event.dateTime).getTime() <= now.getTime())
    return { bookable: false, reason: 'started' };
  if (event.status !== 'PUBLISHED') return { bookable: false, reason: 'not-open' };
  if (event.seatsAvailable <= 0) return { bookable: false, reason: 'sold-out' };
  return { bookable: true, maxTickets: Math.min(MAX_TICKETS_PER_BOOKING, event.seatsAvailable) };
}

/** `cancellableUntil` is the deadline itself (it can be in the past); null = never cancellable. */
export function canCancel(booking: MyBookingDto, now: Date): boolean {
  return (
    booking.status === 'CONFIRMED' &&
    booking.cancellableUntil !== null &&
    new Date(booking.cancellableUntil).getTime() > now.getTime()
  );
}

export const isUpcoming = (booking: MyBookingDto, now: Date) =>
  booking.status === 'CONFIRMED' && new Date(booking.event.dateTime).getTime() > now.getTime();

const eventTime = (booking: MyBookingDto) => new Date(booking.event.dateTime).getTime();

/** Upcoming confirmed bookings (soonest first) vs past and cancelled ones (most recent first). */
export function partitionBookings(bookings: MyBookingDto[], now: Date) {
  const upcoming = bookings
    .filter((b) => isUpcoming(b, now))
    .sort((a, b) => eventTime(a) - eventTime(b));
  const history = bookings
    .filter((b) => !isUpcoming(b, now))
    .sort((a, b) => eventTime(b) - eventTime(a));
  return { upcoming, history };
}
