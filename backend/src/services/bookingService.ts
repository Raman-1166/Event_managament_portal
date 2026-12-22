import {
  DEFAULT_CANCELLATION_CUTOFF_MS,
  IDEMPOTENCY_KEY_TTL_MS,
  cancellationDeadline,
} from '../config/bookingRules';
import { ValidationError } from '../errors/AppError';
import type {
  BookingRecord,
  BookingRepository,
  BookingWithEvent,
  IdempotentBookingResult,
} from '../repositories/bookingRepository';
import type { Clock } from '../types/domain';
import { SystemClock } from '../utils/clock';

export interface BookingServiceOptions {
  /** Cancellation closes this many ms before the event starts (default 24 h; 0 = until the start). */
  cancellationCutoffMs?: number;
}

/** GET /api/bookings/me item: tells the UI until when "Cancel" works (null = not cancellable). */
export type BookingListItem = BookingWithEvent & { cancellableUntil: Date | null };

export class BookingService {
  private readonly cancellationCutoffMs: number;

  constructor(
    private readonly bookingRepo: BookingRepository,
    private readonly clock: Clock = new SystemClock(),
    options: BookingServiceOptions = {},
  ) {
    this.cancellationCutoffMs = options.cancellationCutoffMs ?? DEFAULT_CANCELLATION_CUTOFF_MS;
  }

  async bookTickets(userId: string, eventId: string, tickets: number): Promise<BookingRecord> {
    if (!Number.isInteger(tickets) || tickets < 1) {
      throw new ValidationError('Tickets must be an integer >= 1');
    }

    return this.bookingRepo.bookTicketsAtomically({
      userId,
      eventId,
      tickets,
      now: this.clock.now(),
    });
  }

  bookTicketsIdempotent(
    userId: string,
    eventId: string,
    tickets: number,
    idempotencyKey: string,
  ): Promise<IdempotentBookingResult> {
    if (!Number.isInteger(tickets) || tickets < 1) {
      throw new ValidationError('Tickets must be an integer >= 1');
    }

    const now = this.clock.now();
    return this.bookingRepo.bookTicketsIdempotent({
      userId,
      eventId,
      tickets,
      now,
      idempotencyKey,
      keyExpiresAt: new Date(now.getTime() + IDEMPOTENCY_KEY_TTL_MS),
    });
  }

  async getUserBookings(userId: string): Promise<BookingListItem[]> {
    const bookings = await this.bookingRepo.findByUserId(userId);
    return bookings.map((booking) => ({
      ...booking,
      cancellableUntil:
        booking.status === 'CONFIRMED'
          ? cancellationDeadline(booking.event.dateTime, this.cancellationCutoffMs)
          : null,
    }));
  }

  cancelBooking(userId: string, bookingId: string): Promise<BookingWithEvent> {
    return this.bookingRepo.cancelBookingAtomically({
      userId,
      bookingId,
      now: this.clock.now(),
      cutoffMs: this.cancellationCutoffMs,
    });
  }
}
