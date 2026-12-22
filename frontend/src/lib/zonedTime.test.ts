import { describe, expect, it } from 'vitest';
import { isoToZonedInputs, zonedDateTimeToIso, zonedDayEnd, zonedDayStart } from './zonedTime';

describe('zonedDayStart / zonedDayEnd (date inputs mean a calendar day at the venue)', () => {
  it('converts an IST calendar day to UTC instants', () => {
    expect(zonedDayStart('2027-01-10', 'Asia/Kolkata')).toBe('2027-01-09T18:30:00.000Z');
    expect(zonedDayEnd('2027-01-10', 'Asia/Kolkata')).toBe('2027-01-10T18:29:59.999Z');
  });

  it('works for UTC', () => {
    expect(zonedDayStart('2027-01-10', 'UTC')).toBe('2027-01-10T00:00:00.000Z');
    expect(zonedDayEnd('2027-01-10', 'UTC')).toBe('2027-01-10T23:59:59.999Z');
  });

  it('handles a daylight-saving change inside the day', () => {
    // 14 Mar 2027: New York switches from EST (-5) to EDT (-4) at 02:00.
    expect(zonedDayStart('2027-03-14', 'America/New_York')).toBe('2027-03-14T05:00:00.000Z');
    expect(zonedDayEnd('2027-03-14', 'America/New_York')).toBe('2027-03-15T03:59:59.999Z');
  });

  it('returns null for anything that is not a real YYYY-MM-DD day', () => {
    expect(zonedDayStart('2027-02-30', 'Asia/Kolkata')).toBeNull();
    expect(zonedDayStart('10/01/2027', 'Asia/Kolkata')).toBeNull();
    expect(zonedDayEnd('', 'Asia/Kolkata')).toBeNull();
  });
});

describe('zonedDateTimeToIso / isoToZonedInputs (admin date + time inputs are venue wall-clock time)', () => {
  it('turns an IST date and time into the UTC instant the API stores', () => {
    expect(zonedDateTimeToIso('2027-02-13', '19:30', 'Asia/Kolkata')).toBe(
      '2027-02-13T14:00:00.000Z',
    );
    expect(zonedDateTimeToIso('2027-01-01', '00:15', 'Asia/Kolkata')).toBe(
      '2026-12-31T18:45:00.000Z',
    );
    expect(zonedDateTimeToIso('2027-02-13', '19:30', 'UTC')).toBe('2027-02-13T19:30:00.000Z');
  });

  it('rejects impossible days and times', () => {
    for (const [day, time] of [
      ['2027-02-30', '10:00'],
      ['2027-02-13', '24:00'],
      ['2027-02-13', '7pm'],
      ['2027-02-13', ''],
      ['', '10:00'],
    ] as const) {
      expect(zonedDateTimeToIso(day, time, 'Asia/Kolkata')).toBeNull();
    }
  });

  it('gives the date and time inputs for a stored instant, in the venue time zone', () => {
    expect(isoToZonedInputs('2027-02-13T14:00:00.000Z', 'Asia/Kolkata')).toEqual({
      date: '2027-02-13',
      time: '19:30',
    });
    expect(isoToZonedInputs('2026-12-31T18:45:00.000Z', 'Asia/Kolkata')).toEqual({
      date: '2027-01-01',
      time: '00:15',
    });
  });

  it('gets daylight-saving zones right on the day the clocks change (the time zone is configurable)', () => {
    // New York jumps from 2:00 EST to 3:00 EDT on 14 Mar 2027: 4:00 that morning is EDT (UTC-4).
    expect(zonedDateTimeToIso('2027-03-14', '04:00', 'America/New_York')).toBe(
      '2027-03-14T08:00:00.000Z',
    );
    expect(zonedDateTimeToIso('2027-03-13', '04:00', 'America/New_York')).toBe(
      '2027-03-13T09:00:00.000Z',
    );
    expect(isoToZonedInputs('2027-03-14T08:00:00.000Z', 'America/New_York')).toEqual({
      date: '2027-03-14',
      time: '04:00',
    });
  });

  it('round-trips (minutes only: seconds are not editable)', () => {
    const { date, time } = isoToZonedInputs('2027-05-09T23:59:00.000Z', 'Asia/Kolkata');
    expect(zonedDateTimeToIso(date, time, 'Asia/Kolkata')).toBe('2027-05-09T23:59:00.000Z');
  });
});
