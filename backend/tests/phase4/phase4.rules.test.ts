import { describe, expect, it } from 'vitest';
import {
  EVENT_OWNER_ROLES,
  EVENT_TIMEFRAMES,
  MAX_EVENT_CODE_LENGTH,
  MAX_EVENT_NAME_LENGTH,
  MAX_EVENT_VENUE_LENGTH,
  assertCanManageEvent,
  assertEventEditAllowed,
  assertSeatsCanBeAdded,
  assertStatusTransition,
  assertVersionMatches,
  canManageEvent,
  canViewEvent,
  eventListScope,
  timeframeBounds,
} from '../../src/config/eventRules';
import {
  AppError,
  CONFLICT_CODES,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PreconditionFailedError,
  ValidationError,
} from '../../src/errors/AppError';
import { ROLES } from '../../src/types/domain';
import { splitEventListQuery } from '../../src/validation/eventFieldSchemas';

const admin = { id: 'a-1', role: 'ADMIN' } as const;
const org = { id: 'o-1', role: 'ORGANIZER' } as const;
const otherOrg = { id: 'o-2', role: 'ORGANIZER' } as const;
const user = { id: 'u-1', role: 'USER' } as const;
const event = (status: string, ownerId: string | null = 'o-1') => ({ status, ownerId });

const NOW = new Date('2030-01-01T00:00:00.000Z');
const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);

/** The AppError a function throws (or null): checks class, status and code in one place. */
function thrown(fn: () => unknown): AppError | null {
  try {
    fn();
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  return null;
}

describe('roles and limits', () => {
  it('ORGANIZER sits between USER and ADMIN', () => {
    expect([...ROLES]).toEqual(['USER', 'ORGANIZER', 'ADMIN']);
    expect([...EVENT_OWNER_ROLES]).toEqual(['ORGANIZER', 'ADMIN']);
  });

  it('name/code/venue limits match the admin UI (200 / 40 / 200)', () => {
    expect([MAX_EVENT_NAME_LENGTH, MAX_EVENT_CODE_LENGTH, MAX_EVENT_VENUE_LENGTH]).toEqual([200, 40, 200]);
  });

  it('timeframes are upcoming | past | all', () => {
    expect([...EVENT_TIMEFRAMES]).toEqual(['upcoming', 'past', 'all']);
  });
});

describe('error classes carry machine-readable codes', () => {
  it('ConflictError keeps CONFLICT as the default and accepts a specific code', () => {
    expect(new ConflictError('x')).toMatchObject({ statusCode: 409, code: 'CONFLICT', message: 'x' });
    expect(new ConflictError('taken', 'EVENT_CODE_TAKEN')).toMatchObject({ statusCode: 409, code: 'EVENT_CODE_TAKEN' });
  });

  it('the documented 409 codes', () => {
    expect([...CONFLICT_CODES]).toEqual([
      'EVENT_CODE_TAKEN',
      'CAPACITY_BELOW_BOOKED',
      'EVENT_HAS_BOOKINGS',
      'EVENT_HAS_BOOKED_SEATS',
      'EVENT_COMPLETED',
      'INVALID_STATUS_TRANSITION',
      'CONCURRENT_UPDATE',
      'OWNER_ROLE_INVALID',
      'USER_OWNS_EVENTS',
      'LAST_ADMIN',
      'EMAIL_TAKEN',
      'BOOKING_ALREADY_CANCELLED',
    ]);
  });

  it('PreconditionFailedError is a 412 VERSION_MISMATCH; ForbiddenError accepts a code', () => {
    expect(new PreconditionFailedError('stale')).toMatchObject({ statusCode: 412, code: 'VERSION_MISMATCH' });
    expect(new ForbiddenError()).toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    expect(new ForbiddenError('no', 'NOT_EVENT_OWNER')).toMatchObject({ statusCode: 403, code: 'NOT_EVENT_OWNER' });
  });
});

describe('canViewEvent / canManageEvent', () => {
  it('published and completed events are visible to everyone', () => {
    for (const viewer of [admin, org, otherOrg, user]) {
      expect(canViewEvent(viewer, event('PUBLISHED'))).toBe(true);
      expect(canViewEvent(viewer, event('COMPLETED'))).toBe(true);
    }
  });

  it('a draft is visible to admins and to the organizer who owns it, nobody else', () => {
    expect(canViewEvent(admin, event('DRAFT'))).toBe(true);
    expect(canViewEvent(org, event('DRAFT'))).toBe(true);
    expect(canViewEvent(otherOrg, event('DRAFT'))).toBe(false);
    expect(canViewEvent(user, event('DRAFT', 'u-1'))).toBe(false); // a USER never sees drafts
    expect(canViewEvent(org, event('DRAFT', null))).toBe(false); // unassigned drafts: admins only
  });

  it('admins manage every event; organizers only their own; users none', () => {
    expect(canManageEvent(admin, event('PUBLISHED', null))).toBe(true);
    expect(canManageEvent(admin, event('DRAFT', 'o-2'))).toBe(true);
    expect(canManageEvent(org, event('PUBLISHED'))).toBe(true);
    expect(canManageEvent(org, event('PUBLISHED', 'o-2'))).toBe(false);
    expect(canManageEvent(org, event('PUBLISHED', null))).toBe(false);
    expect(canManageEvent(user, event('PUBLISHED', 'u-1'))).toBe(false);
  });

  it('assertCanManageEvent: 404 for an event the caller cannot see, 403 NOT_EVENT_OWNER for one they only see', () => {
    expect(thrown(() => assertCanManageEvent(org, event('PUBLISHED')))).toBeNull();
    const hidden = thrown(() => assertCanManageEvent(otherOrg, event('DRAFT')));
    expect(hidden).toBeInstanceOf(NotFoundError);
    expect(hidden?.message).toBe('Event not found');
    const visible = thrown(() => assertCanManageEvent(otherOrg, event('PUBLISHED')));
    expect(visible).toBeInstanceOf(ForbiddenError);
    expect(visible).toMatchObject({ statusCode: 403, code: 'NOT_EVENT_OWNER' });
    expect(thrown(() => assertCanManageEvent(org, event('COMPLETED', null)))?.code).toBe('NOT_EVENT_OWNER');
  });
});

describe('eventListScope (lists and search)', () => {
  it('USER: published only; owner filter and other statuses are refused', () => {
    expect(eventListScope(user, {})).toEqual({ statuses: ['PUBLISHED'] });
    expect(thrown(() => eventListScope(user, { owner: 'me' }))).toBeInstanceOf(ForbiddenError);
    expect(thrown(() => eventListScope(user, { status: 'DRAFT' }))).toBeInstanceOf(ForbiddenError);
  });

  it('ORGANIZER without owner: the public catalogue (published only)', () => {
    expect(eventListScope(org, {})).toEqual({ statuses: ['PUBLISHED'] });
    const error = thrown(() => eventListScope(org, { status: 'DRAFT' }));
    expect(error).toBeInstanceOf(ForbiddenError);
    expect(error?.message).toContain('owner=me');
  });

  it('ORGANIZER with owner=me (or their own id): their events in every status, or the one requested', () => {
    expect(eventListScope(org, { owner: 'me' })).toEqual({ ownerId: 'o-1' });
    expect(eventListScope(org, { owner: 'o-1', status: 'DRAFT' })).toEqual({ ownerId: 'o-1', statuses: ['DRAFT'] });
    expect(thrown(() => eventListScope(org, { owner: 'o-2' }))).toBeInstanceOf(ForbiddenError);
  });

  it('ADMIN: owner=none lists the unassigned events (all pre-Phase-4 events); organizers may not', () => {
    expect(eventListScope(admin, { owner: 'none' })).toEqual({ ownerId: null });
    expect(eventListScope(admin, { owner: 'none', status: 'DRAFT' })).toEqual({ ownerId: null, statuses: ['DRAFT'] });
    expect(thrown(() => eventListScope(org, { owner: 'none' }))).toBeInstanceOf(ForbiddenError);
  });

  it('ADMIN: everything; owner=me or any owner id narrows the list', () => {
    expect(eventListScope(admin, {})).toEqual({});
    expect(eventListScope(admin, { status: 'DRAFT' })).toEqual({ statuses: ['DRAFT'] });
    expect(eventListScope(admin, { owner: 'me' })).toEqual({ ownerId: 'a-1' });
    expect(eventListScope(admin, { owner: 'o-2', status: 'COMPLETED' })).toEqual({ ownerId: 'o-2', statuses: ['COMPLETED'] });
  });

  it('timeframeBounds: upcoming = after now, past = at or before now, all = no bound', () => {
    expect(timeframeBounds('upcoming', NOW)).toEqual({ startsAfter: NOW });
    expect(timeframeBounds('past', NOW)).toEqual({ startsAtOrBefore: NOW });
    expect(timeframeBounds('all', NOW)).toEqual({});
    expect(timeframeBounds(undefined, NOW)).toEqual({});
  });

  // The search-filter schema of the real repo may be .strict(): an `owner`/`when` key reaching it would turn
  // every ?owner= / ?when= request into a 400. The split keeps them on the list side.
  it('splitEventListQuery: owner and when are list keys, they never reach the search filters', () => {
    expect(splitEventListQuery({ name: 'jazz', owner: 'me', when: 'past', sort: 'name', page: '2' })).toEqual({
      list: { sort: 'name', owner: 'me', when: 'past' },
      filters: { name: 'jazz', page: '2' },
    });
  });
});

describe('assertEventEditAllowed', () => {
  const upcoming = { dateTime: at(48), status: 'PUBLISHED', totalSeats: 10 };
  const started = { dateTime: at(-1), status: 'PUBLISHED', totalSeats: 10 };
  const completed = { dateTime: at(-48), status: 'COMPLETED', totalSeats: 10 };

  it('a new start time must be in the future (exactly now counts as past)', () => {
    for (const dateTime of [at(-1), NOW]) {
      const error = thrown(() => assertEventEditAllowed({ current: upcoming, changes: { dateTime }, now: NOW }));
      expect(error).toBeInstanceOf(ValidationError);
      expect(error?.message).toBe('Event date must be in the future');
    }
    expect(thrown(() => assertEventEditAllowed({ current: upcoming, changes: { dateTime: at(1) }, now: NOW }))).toBeNull();
  });

  it('re-sending the unchanged (past) start time is fine, so a started event can still get a typo fix', () => {
    const changes = { dateTime: new Date(started.dateTime.getTime()) };
    expect(thrown(() => assertEventEditAllowed({ current: started, changes, now: NOW }))).toBeNull();
  });

  it('a completed event cannot be rescheduled (409 EVENT_COMPLETED), even into the future', () => {
    const error = thrown(() => assertEventEditAllowed({ current: completed, changes: { dateTime: at(24) }, now: NOW }));
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ code: 'EVENT_COMPLETED', message: 'A completed event cannot be rescheduled' });
  });

  it('capacity cannot change once the event has started (boundary: start = now)', () => {
    for (const current of [started, { ...upcoming, dateTime: NOW }]) {
      const error = thrown(() => assertEventEditAllowed({ current, changes: { totalSeats: 12 }, now: NOW }));
      expect(error).toBeInstanceOf(ValidationError);
      expect(error?.message).toBe('Cannot change the capacity of an event that has already started');
    }
    expect(thrown(() => assertEventEditAllowed({ current: started, changes: { totalSeats: 10 }, now: NOW }))).toBeNull();
    expect(thrown(() => assertEventEditAllowed({ current: upcoming, changes: { totalSeats: 12 }, now: NOW }))).toBeNull();
  });

  it('rescheduling a started event into the future re-opens capacity changes in the same request', () => {
    const changes = { dateTime: at(24), totalSeats: 20 };
    expect(thrown(() => assertEventEditAllowed({ current: started, changes, now: NOW }))).toBeNull();
  });
});

describe('assertSeatsCanBeAdded', () => {
  it('only before the start (exactly now = started)', () => {
    expect(thrown(() => assertSeatsCanBeAdded({ dateTime: at(1) }, NOW))).toBeNull();
    for (const dateTime of [NOW, at(-1)]) {
      const error = thrown(() => assertSeatsCanBeAdded({ dateTime }, NOW));
      expect(error).toBeInstanceOf(ValidationError);
      expect(error?.message).toBe('Cannot add seats to an event that has already started');
    }
  });
});

describe('assertVersionMatches (If-Match)', () => {
  it('no expected version = no precondition; equal passes; different is a 412', () => {
    expect(thrown(() => assertVersionMatches({ version: 3 }, undefined))).toBeNull();
    expect(thrown(() => assertVersionMatches({ version: 3 }, 3))).toBeNull();
    const error = thrown(() => assertVersionMatches({ version: 3 }, 2));
    expect(error).toBeInstanceOf(PreconditionFailedError);
    expect(error).toMatchObject({ statusCode: 412, code: 'VERSION_MISMATCH' });
    expect(error?.message).toContain('version 3');
  });
});

describe('assertStatusTransition: same messages, specific codes', () => {
  const base = { dateTime: at(24), seatsBooked: 0, now: NOW };

  it('COMPLETED is final -> EVENT_COMPLETED', () => {
    const error = thrown(() => assertStatusTransition({ ...base, dateTime: at(-24), from: 'COMPLETED', to: 'PUBLISHED' }));
    expect(error).toMatchObject({ statusCode: 409, code: 'EVENT_COMPLETED', message: 'A completed event cannot change status' });
  });

  it('unpublish with booked seats -> EVENT_HAS_BOOKED_SEATS', () => {
    const error = thrown(() => assertStatusTransition({ ...base, seatsBooked: 2, from: 'PUBLISHED', to: 'DRAFT' }));
    expect(error).toMatchObject({ code: 'EVENT_HAS_BOOKED_SEATS', message: 'Cannot unpublish an event while 2 seats are booked' });
  });

  it('complete a draft -> INVALID_STATUS_TRANSITION', () => {
    const error = thrown(() => assertStatusTransition({ ...base, dateTime: at(-1), from: 'DRAFT', to: 'COMPLETED' }));
    expect(error).toMatchObject({ code: 'INVALID_STATUS_TRANSITION', message: 'Only a published event can be marked as completed' });
  });
});
