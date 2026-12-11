import { ValidationError } from '../errors/AppError';
import type {
  BookingRecord,
  BookingRepository,
  BookingWithEvent,
} from '../repositories/bookingRepository';
import type { Clock } from '../types/domain';
import { SystemClock } from '../utils/clock';

export class BookingService {
  constructor(
    private readonly bookingRepo: BookingRepository,
    private readonly clock: Clock = new SystemClock(),
  ) {}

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

  getUserBookings(userId: string): Promise<BookingWithEvent[]> {
    return this.bookingRepo.findByUserId(userId);
  }

  cancelBooking(userId: string, bookingId: string): Promise<BookingWithEvent> {
    return this.bookingRepo.cancelBookingAtomically({
      userId,
      bookingId,
      now: this.clock.now(),
    });
  }
}
