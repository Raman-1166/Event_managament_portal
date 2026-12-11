import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BookingService } from '../../src/services/bookingService';
import type { BookingRecord, BookingRepository } from '../../src/repositories/bookingRepository';
import { NotFoundError, ValidationError } from '../../src/errors/AppError';

function createMockBookingRepo(): BookingRepository {
  return {
    bookTicketsAtomically: vi.fn(),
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
