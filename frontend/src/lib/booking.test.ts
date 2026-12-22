import { describe, expect, it } from 'vitest';
import { daysFromNow, makeEvent, makeMyBooking, NOW } from '../test/fixtures';
import { canCancel, getBookability, partitionBookings } from './booking';

const HOUR = 3_600_000;
const inHours = (h: number) => new Date(NOW.getTime() + h * HOUR).toISOString();

describe('getBookability (UX only: the server has the final word)', () => {
  it('allows up to 10 tickets, or the seats left if fewer', () => {
    expect(
      getBookability(makeEvent({ dateTime: daysFromNow(5), seatsAvailable: 120 }), NOW),
    ).toEqual({
      bookable: true,
      maxTickets: 10,
    });
    expect(getBookability(makeEvent({ dateTime: daysFromNow(5), seatsAvailable: 3 }), NOW)).toEqual(
      {
        bookable: true,
        maxTickets: 3,
      },
    );
  });

  it('explains why booking is closed', () => {
    expect(
      getBookability(makeEvent({ status: 'COMPLETED', dateTime: daysFromNow(-1) }), NOW),
    ).toEqual({
      bookable: false,
      reason: 'ended',
    });
    expect(getBookability(makeEvent({ dateTime: NOW.toISOString() }), NOW)).toEqual({
      bookable: false,
      reason: 'started',
    });
    expect(getBookability(makeEvent({ dateTime: daysFromNow(5), seatsAvailable: 0 }), NOW)).toEqual(
      {
        bookable: false,
        reason: 'sold-out',
      },
    );
    expect(getBookability(makeEvent({ dateTime: daysFromNow(5), status: 'DRAFT' }), NOW)).toEqual({
      bookable: false,
      reason: 'not-open',
    });
  });
});

describe('canCancel', () => {
  it('is true only for a confirmed booking before its deadline', () => {
    expect(canCancel(makeMyBooking({ cancellableUntil: inHours(1) }), NOW)).toBe(true);
    expect(canCancel(makeMyBooking({ cancellableUntil: NOW.toISOString() }), NOW)).toBe(false);
    expect(canCancel(makeMyBooking({ cancellableUntil: inHours(-1) }), NOW)).toBe(false);
    expect(canCancel(makeMyBooking({ cancellableUntil: null }), NOW)).toBe(false);
    expect(
      canCancel(
        makeMyBooking({
          status: 'CANCELLED',
          cancelledAt: NOW.toISOString(),
          cancellableUntil: inHours(5),
        }),
        NOW,
      ),
    ).toBe(false);
  });
});

describe('partitionBookings', () => {
  it('splits confirmed upcoming bookings (soonest first) from past and cancelled ones (latest first)', () => {
    const later = makeMyBooking({}, { name: 'Later', dateTime: daysFromNow(20) });
    const sooner = makeMyBooking({}, { name: 'Sooner', dateTime: daysFromNow(2) });
    const cancelled = makeMyBooking(
      { status: 'CANCELLED', cancelledAt: NOW.toISOString(), cancellableUntil: null },
      { name: 'Cancelled', dateTime: daysFromNow(10) },
    );
    const past = makeMyBooking({}, { name: 'Past', dateTime: daysFromNow(-3) });
    const older = makeMyBooking({}, { name: 'Older', dateTime: daysFromNow(-30) });

    const { upcoming, history } = partitionBookings([older, later, cancelled, past, sooner], NOW);
    expect(upcoming.map((b) => b.event.name)).toEqual(['Sooner', 'Later']);
    expect(history.map((b) => b.event.name)).toEqual(['Cancelled', 'Past', 'Older']);
  });
});
