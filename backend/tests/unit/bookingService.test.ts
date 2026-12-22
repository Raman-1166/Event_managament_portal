import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BookingService } from '../../src/services/bookingService';
import type {
  BookingRecord,
  BookingRepository,
  BookingWithEvent,
} from '../../src/repositories/bookingRepository';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../src/errors/AppError';

function createMockBookingRepo(): BookingRepository {
  return {
    bookTicketsAtomically: vi.fn(),
    bookTicketsIdempotent: vi.fn(),
    findByUserId: vi.fn(),
    cancelBookingAtomically: vi.fn(),
  };
}

describe('BookingService', () => {
  const fixedNow = new Date('2026-12-15T12:00:00.000Z');
  let bookingRepo: ReturnType<typeof createMockBookingRepo>;
  let bookingService: BookingService;

  beforeEach(() => {
    bookingRepo = createMockBookingRepo();
    bookingService = new BookingService(bookingRepo, { now: () => fixedNow });
  });

  describe('bookTickets', () => {
    it('books tickets atomically using injected clock.now()', async () => {
      const expected: BookingRecord = {
        id: 'bk-1',
        userId: 'user-1',
        eventId: 'evt-1',
        tickets: 3,
        totalPrice: 7500,
        bookedAt: fixedNow,
        status: 'CONFIRMED',
        cancelledAt: null,
      };
      vi.mocked(bookingRepo.bookTicketsAtomically).mockResolvedValue(expected);

      const result = await bookingService.bookTickets('user-1', 'evt-1', 3);

      expect(bookingRepo.bookTicketsAtomically).toHaveBeenCalledWith({
        userId: 'user-1',
        eventId: 'evt-1',
        tickets: 3,
        now: fixedNow,
      });
      expect(result).toEqual(expected);
    });

    it('rejects non-positive or non-integer ticket counts before hitting repository', async () => {
      for (const invalid of [0, -2, 1.5]) {
        await expect(bookingService.bookTickets('user-1', 'evt-1', invalid)).rejects.toBeInstanceOf(
          ValidationError,
        );
      }
      expect(bookingRepo.bookTicketsAtomically).not.toHaveBeenCalled();
    });

    it('propagates NotFoundError and ValidationError from repository', async () => {
      vi.mocked(bookingRepo.bookTicketsAtomically).mockRejectedValueOnce(
        new NotFoundError('Event not found'),
      );
      await expect(bookingService.bookTickets('user-1', 'missing', 1)).rejects.toBeInstanceOf(
        NotFoundError,
      );

      vi.mocked(bookingRepo.bookTicketsAtomically).mockRejectedValueOnce(
        new ValidationError('Not enough seats available'),
      );
      await expect(bookingService.bookTickets('user-1', 'evt-1', 10)).rejects.toBeInstanceOf(
        ValidationError,
      );
    });
  });

  describe('getUserBookings', () => {
    it('returns user bookings with event summaries from repository', async () => {
      const bookings: BookingWithEvent[] = [
        {
          id: 'bk-1',
          userId: 'user-1',
          eventId: 'evt-1',
          tickets: 2,
          totalPrice: 4000,
          bookedAt: fixedNow,
          status: 'CONFIRMED',
          cancelledAt: null,
          event: {
            id: 'evt-1',
            code: 'EVT-1',
            name: 'Concert Night',
            venue: 'Main Hall',
            category: 'concert',
            dateTime: new Date('2027-01-10T18:00:00.000Z'),
            ticketPrice: 2000,
            currency: 'INR',
            imageUrl: null,
            status: 'PUBLISHED',
          },
        },
      ];
      vi.mocked(bookingRepo.findByUserId).mockResolvedValue(bookings);

      const result = await bookingService.getUserBookings('user-1');

      expect(bookingRepo.findByUserId).toHaveBeenCalledWith('user-1');
      expect(result).toEqual([
        {
          ...bookings[0],
          cancellableUntil: new Date('2027-01-09T18:00:00.000Z'),
        },
      ]);
    });
  });

  describe('cancelBooking', () => {
    it('cancels booking atomically using injected clock.now()', async () => {
      const cancelled: BookingWithEvent = {
        id: 'bk-1',
        userId: 'user-1',
        eventId: 'evt-1',
        tickets: 2,
        totalPrice: 4000,
        bookedAt: new Date('2026-12-10T10:00:00.000Z'),
        status: 'CANCELLED',
        cancelledAt: fixedNow,
        event: {
          id: 'evt-1',
          code: 'EVT-1',
          name: 'Concert Night',
          venue: 'Main Hall',
          category: 'concert',
          dateTime: new Date('2027-01-10T18:00:00.000Z'),
          ticketPrice: 2000,
          currency: 'INR',
          imageUrl: null,
          status: 'PUBLISHED',
        },
      };
      vi.mocked(bookingRepo.cancelBookingAtomically).mockResolvedValue(cancelled);

      const result = await bookingService.cancelBooking('user-1', 'bk-1');

      expect(bookingRepo.cancelBookingAtomically).toHaveBeenCalledWith({
        userId: 'user-1',
        bookingId: 'bk-1',
        now: fixedNow,
        cutoffMs: 86_400_000,
      });
      expect(result).toEqual(cancelled);
    });

    it('propagates ForbiddenError and ConflictError from repository', async () => {
      vi.mocked(bookingRepo.cancelBookingAtomically).mockRejectedValueOnce(
        new ForbiddenError('Forbidden'),
      );
      await expect(bookingService.cancelBooking('user-2', 'bk-1')).rejects.toBeInstanceOf(
        ForbiddenError,
      );

      vi.mocked(bookingRepo.cancelBookingAtomically).mockRejectedValueOnce(
        new ConflictError('Already cancelled'),
      );
      await expect(bookingService.cancelBooking('user-1', 'bk-1')).rejects.toBeInstanceOf(
        ConflictError,
      );
    });
  });
});
