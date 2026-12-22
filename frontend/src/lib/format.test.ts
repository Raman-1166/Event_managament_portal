import { describe, expect, it } from 'vitest';
import {
  bookingRef,
  formatDateTile,
  formatEventDateTime,
  formatMoney,
  formatRelativeTime,
  formatShortDate,
  seatsLabel,
} from './format';

const IST = 'Asia/Kolkata';

describe('formatMoney (amounts are integer paise)', () => {
  it('formats whole rupees without decimals, with Indian digit grouping', () => {
    expect(formatMoney(149_900)).toBe('₹1,499');
    expect(formatMoney(10_000_000)).toBe('₹1,00,000');
  });

  it('keeps paise when there are any', () => {
    expect(formatMoney(149_950)).toBe('₹1,499.50');
    expect(formatMoney(5)).toBe('₹0.05');
  });

  it('shows Free for a zero price', () => {
    expect(formatMoney(0)).toBe('Free');
  });
});

describe('formatEventDateTime', () => {
  it('shows the event time in the venue time zone (IST), not the browser zone', () => {
    const text = formatEventDateTime('2027-02-13T14:00:00.000Z', IST);
    expect(text).toMatch(/Sat/);
    expect(text).toMatch(/13 Feb 2027/);
    expect(text).toMatch(/7:30/);
    expect(text).toMatch(/pm/i);
    expect(text).toMatch(/IST/);
  });
});

describe('formatShortDate', () => {
  it('formats a day without the time', () => {
    expect(formatShortDate('2027-01-10T06:00:00.000Z', IST)).toBe('10 Jan 2027');
  });
});

describe('formatDateTile', () => {
  it('splits a date into tile parts in the event time zone', () => {
    expect(formatDateTile('2027-02-13T14:00:00.000Z', IST)).toEqual({
      day: '13',
      month: 'FEB',
      weekday: 'SAT',
    });
  });

  it('uses the IST calendar day when UTC is still on the previous day', () => {
    // 20:00 UTC on the 13th is 01:30 IST on the 14th.
    expect(formatDateTile('2027-02-13T20:00:00.000Z', IST)).toEqual({
      day: '14',
      month: 'FEB',
      weekday: 'SUN',
    });
  });
});

describe('formatRelativeTime', () => {
  const now = new Date('2027-01-15T04:30:00.000Z');
  const later = (ms: number) => new Date(now.getTime() + ms).toISOString();
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  it('picks a readable unit', () => {
    expect(formatRelativeTime(later(20 * MIN), now)).toBe('in 20 minutes');
    expect(formatRelativeTime(later(5 * HOUR), now)).toBe('in 5 hours');
    expect(formatRelativeTime(later(1 * DAY), now)).toBe('tomorrow');
    expect(formatRelativeTime(later(3 * DAY), now)).toBe('in 3 days');
    expect(formatRelativeTime(later(29 * DAY), now)).toBe('in 4 weeks');
    expect(formatRelativeTime(later(-2 * DAY), now)).toBe('2 days ago');
  });
});

describe('seatsLabel', () => {
  it('describes availability', () => {
    expect(seatsLabel(0, 200)).toEqual({ text: 'Sold out', tone: 'danger' });
    expect(seatsLabel(1, 200)).toEqual({ text: 'Only 1 seat left', tone: 'warning' });
    expect(seatsLabel(9, 200)).toEqual({ text: 'Only 9 seats left', tone: 'warning' });
    expect(seatsLabel(120, 200)).toEqual({ text: '120 seats left', tone: 'neutral' });
  });

  it('warns when 10% or less of a large venue is left', () => {
    expect(seatsLabel(150, 2000)).toEqual({ text: 'Only 150 seats left', tone: 'warning' });
  });
});

describe('bookingRef', () => {
  it('is a short upper-case reference derived from the id', () => {
    expect(bookingRef('3f2b9c1d-8e7a-4b6c-9d0e-1f2a3b4c5d6e')).toBe('3F2B9C1D');
  });
});
