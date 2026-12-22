import { describe, expect, it } from 'vitest';
import { daysFromNow, makeEvent, NOW } from '../test/fixtures';
import { adminActions, needsCompletion, seatsBooked } from './eventAdmin';

const future = daysFromNow(30);
const past = daysFromNow(-1);

describe('seatsBooked', () => {
  it('is the capacity minus the seats left', () => {
    expect(seatsBooked(makeEvent({ totalSeats: 200, seatsAvailable: 120 }))).toBe(80);
  });
});

describe('adminActions (mirrors the backend status rules, so the UI only offers what can work)', () => {
  it('a future draft can be published, get more seats, and be deleted', () => {
    const actions = adminActions(
      makeEvent({ status: 'DRAFT', dateTime: future, totalSeats: 100, seatsAvailable: 100 }),
      NOW,
    );
    expect(actions).toEqual({
      publish: { allowed: true },
      unpublish: null,
      complete: null,
      addSeats: { allowed: true, max: 999_900 },
      remove: { allowed: true },
    });
  });

  it('a draft whose start time has passed cannot be published or get more seats', () => {
    const actions = adminActions(makeEvent({ status: 'DRAFT', dateTime: past }), NOW);
    expect(actions.publish).toEqual({
      allowed: false,
      reason: 'It can’t be published because its start time has passed. Change the date first.',
    });
    expect(actions.addSeats).toEqual({
      allowed: false,
      reason: 'Seats can’t be added after the event has started.',
    });
  });

  it('a published event goes back to draft only while no seats are booked', () => {
    const open = (seatsAvailable: number) =>
      adminActions(
        makeEvent({ status: 'PUBLISHED', dateTime: future, totalSeats: 100, seatsAvailable }),
        NOW,
      );
    expect(open(100).unpublish).toEqual({ allowed: true });
    expect(open(99).unpublish).toEqual({
      allowed: false,
      reason: 'It can’t go back to draft while 1 seat is booked.',
    });
    expect(open(40).unpublish).toEqual({
      allowed: false,
      reason: 'It can’t go back to draft while 60 seats are booked.',
    });
  });

  it('a published event can be marked completed only once it has started', () => {
    expect(
      adminActions(makeEvent({ status: 'PUBLISHED', dateTime: future }), NOW).complete,
    ).toEqual({
      allowed: false,
      reason: 'You can mark it as completed once the event has started.',
    });
    expect(adminActions(makeEvent({ status: 'PUBLISHED', dateTime: past }), NOW).complete).toEqual({
      allowed: true,
    });
  });

  it('an event with booked seats cannot be deleted', () => {
    expect(
      adminActions(makeEvent({ status: 'PUBLISHED', totalSeats: 100, seatsAvailable: 90 }), NOW)
        .remove,
    ).toEqual({ allowed: false, reason: 'Events with booked seats can’t be deleted.' });
  });

  it('a completed event is final: nothing to offer', () => {
    expect(adminActions(makeEvent({ status: 'COMPLETED', dateTime: past }), NOW)).toEqual({
      publish: null,
      unpublish: null,
      complete: null,
      addSeats: null,
      remove: null,
    });
  });

  it('caps added seats at the backend’s capacity limit (10,00,000)', () => {
    const full = makeEvent({
      status: 'PUBLISHED',
      dateTime: future,
      totalSeats: 1_000_000,
      seatsAvailable: 10,
    });
    expect(adminActions(full, NOW).addSeats).toEqual({
      allowed: false,
      reason: 'It’s already at the maximum capacity of 10,00,000 seats.',
    });
  });
});

describe('needsCompletion', () => {
  it('flags published events that have started (the admin should mark them completed)', () => {
    expect(needsCompletion(makeEvent({ status: 'PUBLISHED', dateTime: past }), NOW)).toBe(true);
    expect(needsCompletion(makeEvent({ status: 'PUBLISHED', dateTime: future }), NOW)).toBe(false);
    expect(needsCompletion(makeEvent({ status: 'DRAFT', dateTime: past }), NOW)).toBe(false);
    expect(needsCompletion(makeEvent({ status: 'COMPLETED', dateTime: past }), NOW)).toBe(false);
  });
});
