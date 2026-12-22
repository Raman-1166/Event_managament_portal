import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CANCELLATION_CUTOFF_MS,
  MAX_TICKETS_PER_BOOKING,
  cancellationDeadline,
  describeCutoff,
} from '../../src/config/bookingRules';
import {
  EVENT_STATUSES,
  assertStatusTransition,
  canViewEvent,
  statusesVisibleTo,
  type EventStatus,
} from '../../src/config/eventRules';
import { ConflictError, ForbiddenError, ValidationError } from '../../src/errors/AppError';

const NOW = new Date('2030-01-01T00:00:00.000Z');
const FUTURE = new Date('2030-02-01T00:00:00.000Z');
const PAST = new Date('2029-12-01T00:00:00.000Z');

describe('booking rules', () => {
  it('caps a booking at 10 tickets and closes cancellation 24 hours before the start by default', () => {
    expect(MAX_TICKETS_PER_BOOKING).toBe(10);
    expect(DEFAULT_CANCELLATION_CUTOFF_MS).toBe(24 * 3_600_000);
  });

  it('cancellationDeadline = event start - cutoff', () => {
    expect(cancellationDeadline(FUTURE, DEFAULT_CANCELLATION_CUTOFF_MS).toISOString()).toBe('2030-01-31T00:00:00.000Z');
    expect(cancellationDeadline(FUTURE, 0).toISOString()).toBe(FUTURE.toISOString());
  });

  it.each([
    [24 * 3_600_000, '24 hours'],
    [3_600_000, '1 hour'],
    [90 * 60_000, '90 minutes'],
  ])('describeCutoff(%i) -> %s', (ms, text) => {
    expect(describeCutoff(ms)).toBe(text);
  });
});

describe('event visibility', () => {
  it('lists: a USER only gets PUBLISHED; an ADMIN gets every status unless they filter', () => {
    expect(statusesVisibleTo('USER')).toEqual(['PUBLISHED']);
    expect(statusesVisibleTo('USER', 'PUBLISHED')).toEqual(['PUBLISHED']);
    expect(statusesVisibleTo('ADMIN')).toBeUndefined();
    expect(statusesVisibleTo('ADMIN', 'DRAFT')).toEqual(['DRAFT']);
  });

  it.each(['DRAFT', 'COMPLETED'] as const)('a USER filtering by %s -> 403', (status) => {
    expect(() => statusesVisibleTo('USER', status)).toThrow(ForbiddenError);
  });

  // [PHASE 4] canViewEvent(role, status) became canViewEvent(viewer, event): a draft is also visible to the
  // organizer who owns it (phase4.rules.test.ts). The USER/ADMIN expectations below are unchanged.
  it('single event: a USER can open PUBLISHED and COMPLETED events, never a DRAFT', () => {
    const user = { id: 'u-1', role: 'USER' } as const;
    const admin = { id: 'a-1', role: 'ADMIN' } as const;
    const event = (status: string) => ({ status, ownerId: null });
    expect(canViewEvent(user, event('PUBLISHED'))).toBe(true);
    expect(canViewEvent(user, event('COMPLETED'))).toBe(true);
    expect(canViewEvent(user, event('DRAFT'))).toBe(false);
    expect(EVENT_STATUSES.every((status) => canViewEvent(admin, event(status)))).toBe(true);
  });
});

describe('event status transitions', () => {
  const upcoming = { dateTime: FUTURE, seatsBooked: 0, now: NOW };

  it.each<[string, EventStatus, { dateTime: Date; seatsBooked: number; now: Date }]>([
    ['DRAFT', 'PUBLISHED', upcoming],
    ['PUBLISHED', 'DRAFT', upcoming],
    ['PUBLISHED', 'COMPLETED', { dateTime: PAST, seatsBooked: 3, now: NOW }],
    ['PUBLISHED', 'COMPLETED', { dateTime: NOW, seatsBooked: 0, now: NOW }], // boundary: started exactly now
    ['DRAFT', 'DRAFT', upcoming], // same status = no-op
    ['COMPLETED', 'COMPLETED', { dateTime: PAST, seatsBooked: 0, now: NOW }],
  ])('%s -> %s is allowed', (from, to, context) => {
    expect(() => assertStatusTransition({ from, to, ...context })).not.toThrow();
  });

  it.each<[string, EventStatus, Partial<{ dateTime: Date; seatsBooked: number }>, typeof ValidationError, RegExp]>([
    ['DRAFT', 'PUBLISHED', { dateTime: PAST }, ValidationError, /already started/],
    ['DRAFT', 'PUBLISHED', { dateTime: NOW }, ValidationError, /already started/], // boundary
    ['PUBLISHED', 'DRAFT', { seatsBooked: 2 }, ConflictError, /2 seats are booked/],
    ['PUBLISHED', 'COMPLETED', {}, ValidationError, /after it has started/],
    ['DRAFT', 'COMPLETED', { dateTime: PAST }, ConflictError, /Only a published event/],
    ['COMPLETED', 'PUBLISHED', { dateTime: PAST }, ConflictError, /completed event cannot change status/],
    ['COMPLETED', 'DRAFT', { dateTime: PAST }, ConflictError, /completed event cannot change status/],
  ])('%s -> %s is refused', (from, to, overrides, errorType, message) => {
    const attempt = () => assertStatusTransition({ from, to, ...upcoming, ...overrides });
    expect(attempt).toThrow(errorType);
    expect(attempt).toThrow(message);
  });
});
