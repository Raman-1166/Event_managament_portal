// Exercises the BookingService snippet (the real service was not shared; see phase2-missing-files.md).
import { describe, expect, it, vi } from 'vitest';
import type { BookingRepository, BookingWithEvent } from '../../src/repositories/bookingRepository';
import { BookingService } from '../../src/services/bookingService';

const NOW = new Date('2030-01-01T00:00:00.000Z');
const START = new Date('2030-01-10T18:30:00.000Z');
const clock = { now: () => NOW };

function bookingWithEvent(status: string): BookingWithEvent {
  return {
    id: `b-${status}`,
    userId: 'u-1',
    eventId: 'e-1',
    tickets: 2,
    totalPrice: 100_000,
    bookedAt: NOW,
    status,
    cancelledAt: status === 'CANCELLED' ? NOW : null,
    event: {
      id: 'e-1',
      code: 'JAZZ-01',
      name: 'Jazz',
      venue: 'Hall',
      category: 'concert',
      dateTime: START,
      ticketPrice: 50_000,
      currency: 'INR',
      imageUrl: null,
      status: 'PUBLISHED',
    },
  };
}

function repository() {
  return {
    bookTicketsAtomically: vi.fn(async (_params: unknown) => bookingWithEvent('CONFIRMED')),
    bookTicketsIdempotent: vi.fn(async (_params: unknown) => ({ booking: bookingWithEvent('CONFIRMED'), replayed: false })),
    findByUserId: vi.fn(async (_userId: string) => [bookingWithEvent('CONFIRMED'), bookingWithEvent('CANCELLED')]),
    cancelBookingAtomically: vi.fn(async (_params: unknown) => bookingWithEvent('CANCELLED')),
  };
}

describe('BookingService (Phase 2)', () => {
  it('idempotent booking: passes the key and an expiry 24 hours from now', async () => {
    const repo = repository();
    await new BookingService(repo as unknown as BookingRepository, clock).bookTicketsIdempotent('u-1', 'e-1', 2, 'key-1');
    expect(repo.bookTicketsIdempotent).toHaveBeenCalledWith({
      userId: 'u-1',
      eventId: 'e-1',
      tickets: 2,
      now: NOW,
      idempotencyKey: 'key-1',
      keyExpiresAt: new Date('2030-01-02T00:00:00.000Z'),
    });
  });

  it('cancel: passes the configured cutoff (24 hours by default)', async () => {
    const repo = repository();
    await new BookingService(repo as unknown as BookingRepository, clock).cancelBooking('u-1', 'b-1');
    expect(repo.cancelBookingAtomically).toHaveBeenCalledWith({ userId: 'u-1', bookingId: 'b-1', now: NOW, cutoffMs: 86_400_000 });

    const custom = repository();
    await new BookingService(custom as unknown as BookingRepository, clock, { cancellationCutoffMs: 0 }).cancelBooking('u-1', 'b-1');
    expect(custom.cancelBookingAtomically).toHaveBeenCalledWith({ userId: 'u-1', bookingId: 'b-1', now: NOW, cutoffMs: 0 });
  });

  it('my bookings: CONFIRMED ones say until when they can be cancelled; cancelled ones say null', async () => {
    const repo = repository();
    const list = await new BookingService(repo as unknown as BookingRepository, clock, {
      cancellationCutoffMs: 48 * 3_600_000,
    }).getUserBookings('u-1');
    expect(list.map((booking) => [booking.status, booking.cancellableUntil?.toISOString() ?? null])).toEqual([
      ['CONFIRMED', '2030-01-08T18:30:00.000Z'],
      ['CANCELLED', null],
    ]);
  });
});
