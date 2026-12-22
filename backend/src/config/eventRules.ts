import { ConflictError, ForbiddenError, NotFoundError, PreconditionFailedError, ValidationError } from '../errors/AppError';
import type { Role } from '../types/domain';

/**
 * Currencies an event can be priced in. Prices are stored as integers in MINOR units (paise), so only
 * add 2-decimal currencies here. Price filters/sorting compare raw integers, so they assume a single
 * currency: add a second one only together with per-currency filtering.
 */
export const SUPPORTED_CURRENCIES = ['INR'] as const;
export type Currency = (typeof SUPPORTED_CURRENCIES)[number];
export const DEFAULT_CURRENCY: Currency = 'INR';

/**
 * Sanity cap for one event's capacity (bigger than any real venue). Keeps every seat counter far
 * below Prisma's signed 32-bit `Int`, which would otherwise fail with a 500 when the row is read.
 */
export const MAX_EVENT_CAPACITY = 1_000_000;

/** Prisma `Int` upper bound (signed 32-bit). */
export const MAX_INT32 = 2_147_483_647;

// ---------------------------------------------------------------------------------------------------
// Phase 2: status, sorting, descriptive fields, visibility.
// ---------------------------------------------------------------------------------------------------

/**
 * DRAFT: being prepared, invisible to users, not bookable. PUBLISHED: listed and bookable until it
 * starts. COMPLETED: the event has taken place (set by an admin after the start); final.
 */
export const EVENT_STATUSES = ['DRAFT', 'PUBLISHED', 'COMPLETED'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

/** A new event starts as DRAFT or PUBLISHED. PUBLISHED is the default so existing clients see no change. */
export const CREATABLE_EVENT_STATUSES = ['DRAFT', 'PUBLISHED'] as const;
export type CreatableEventStatus = (typeof CREATABLE_EVENT_STATUSES)[number];
export const DEFAULT_EVENT_STATUS: CreatableEventStatus = 'PUBLISHED';

/** `?sort=` values: a field name, `-` prefix = descending. Every order ends with `id` as tie-breaker. */
export const EVENT_SORTS = [
  'dateTime',
  '-dateTime',
  'ticketPrice',
  '-ticketPrice',
  'name',
  '-name',
  'createdAt',
  '-createdAt',
] as const;
export type EventSort = (typeof EVENT_SORTS)[number];
export const DEFAULT_EVENT_SORT: EventSort = 'dateTime';

export const MAX_DESCRIPTION_LENGTH = 2000;
export const MAX_IMAGE_URL_LENGTH = 2048;

// Phase 4: text limits (the same numbers the admin UI enforces) — long values broke layouts and logs.
export const MAX_EVENT_NAME_LENGTH = 200;
export const MAX_EVENT_CODE_LENGTH = 40;
export const MAX_EVENT_VENUE_LENGTH = 200;

/**
 * Statuses a list may return for this role. undefined = no status filter (admins see everything).
 * Users only ever get PUBLISHED; asking for anything else is a 403, not a silently different answer.
 */
export function statusesVisibleTo(role: Role, requested?: EventStatus): readonly EventStatus[] | undefined {
  if (role === 'ADMIN') {
    return requested ? [requested] : undefined;
  }
  if (requested && requested !== 'PUBLISHED') {
    throw new ForbiddenError('Only admins can list DRAFT or COMPLETED events');
  }
  return ['PUBLISHED'];
}

// ---------------------------------------------------------------------------------------------------
// Phase 4: organizers own events. ADMIN manages everything; an ORGANIZER manages the events they own;
// ownerId null = unassigned (every pre-Phase-4 event): admins only.
// ---------------------------------------------------------------------------------------------------

/** Who is asking (req.user without the email). */
export interface Viewer {
  id: string;
  role: Role;
}

/** The two event columns every permission decision needs. */
export interface OwnedEvent {
  status: string;
  ownerId: string | null;
}

/** Roles that may own (manage) an event. */
export const EVENT_OWNER_ROLES = ['ORGANIZER', 'ADMIN'] as const satisfies readonly Role[];

const ownsEvent = (viewer: Viewer, event: OwnedEvent): boolean =>
  viewer.role === 'ORGANIZER' && event.ownerId !== null && event.ownerId === viewer.id;

/**
 * Single-event reads: everyone may open PUBLISHED and COMPLETED events (booking history); a DRAFT only its
 * owner and admins. Other organizers' drafts do not exist for them (404), like for users.
 */
export function canViewEvent(viewer: Viewer, event: OwnedEvent): boolean {
  return viewer.role === 'ADMIN' || event.status !== 'DRAFT' || ownsEvent(viewer, event);
}

/** Edit, status, add seats, delete. Owner changes are admin-only (route level). */
export function canManageEvent(viewer: Viewer, event: OwnedEvent): boolean {
  return viewer.role === 'ADMIN' || ownsEvent(viewer, event);
}

/** 404 when the caller cannot even see the event (someone else's draft), 403 when they can see but not manage it. */
export function assertCanManageEvent(viewer: Viewer, event: OwnedEvent): void {
  if (!canViewEvent(viewer, event)) throw new NotFoundError('Event not found');
  if (!canManageEvent(viewer, event)) {
    throw new ForbiddenError('You can only manage events you own', 'NOT_EVENT_OWNER');
  }
}

/**
 * What a list may return for this caller: statuses (undefined = all) and an owner (undefined = anyone,
 * null = unassigned events).
 */
export interface EventListScope {
  statuses?: readonly EventStatus[];
  ownerId?: string | null;
}

/** `?owner=` values besides a user id. */
export const OWNER_ME = 'me';
export const OWNER_NONE = 'none';

/**
 * `?status=` and `?owner=` (me | none | a user id) for GET /events and /events/search.
 * - USER: published only; no owner filter.
 * - ORGANIZER: without owner the public catalogue (published only); with owner=me their own events in every
 *   status (or the one asked for); anyone else's events (or none) are refused.
 * - ADMIN: everything; owner narrows the list to one owner, none to the unassigned events.
 */
export function eventListScope(viewer: Viewer, requested: { status?: EventStatus; owner?: string }): EventListScope {
  const { status, owner } = requested;
  if (owner === undefined) {
    if (viewer.role === 'ORGANIZER' && status !== undefined && status !== 'PUBLISHED') {
      throw new ForbiddenError('Organizers can list DRAFT or COMPLETED events only for their own events (owner=me)');
    }
    const statuses = statusesVisibleTo(viewer.role, status);
    return statuses ? { statuses } : {};
  }
  if (viewer.role === 'USER') {
    throw new ForbiddenError('Only organizers and admins can filter events by owner');
  }
  const ownerId = owner === OWNER_ME ? viewer.id : owner === OWNER_NONE ? null : owner;
  if (viewer.role === 'ORGANIZER' && ownerId !== viewer.id) {
    throw new ForbiddenError('Organizers can only list their own events (owner=me)');
  }
  return status ? { ownerId, statuses: [status] } : { ownerId };
}

/** `?when=` on GET /events/search (the admin list's Upcoming / Past / All). */
export const EVENT_TIMEFRAMES = ['upcoming', 'past', 'all'] as const;
export type EventTimeframe = (typeof EVENT_TIMEFRAMES)[number];

/** upcoming = starts after now; past = started at or before now (same boundary as booking); all = no bound. */
export function timeframeBounds(
  when: EventTimeframe | undefined,
  now: Date,
): { startsAfter?: Date; startsAtOrBefore?: Date } {
  if (when === 'upcoming') return { startsAfter: now };
  if (when === 'past') return { startsAtOrBefore: now };
  return {};
}

/** Optimistic concurrency: undefined = the client sent no If-Match (old clients), so nothing to check. */
export function assertVersionMatches(current: { version: number }, expectedVersion: number | undefined): void {
  if (expectedVersion !== undefined && current.version !== expectedVersion) {
    throw new PreconditionFailedError(
      `The event was changed by someone else (it is now at version ${current.version}); reload it and try again`,
    );
  }
}

export interface EventEditCheck {
  current: { dateTime: Date; status: string; totalSeats: number };
  changes: { dateTime?: Date; totalSeats?: number };
  now: Date;
}

/**
 * PUT /events/{id} rules that depend on time:
 * - a NEW start time must be in the future (re-sending the unchanged one is fine: typo fixes on past events);
 * - a COMPLETED event is never rescheduled (it would be "completed" with a future start);
 * - capacity is frozen once the event has started (same rule as add-seats; a reschedule into the future in
 *   the same request re-opens it).
 */
export function assertEventEditAllowed({ current, changes, now }: EventEditCheck): void {
  const newStart =
    changes.dateTime !== undefined && changes.dateTime.getTime() !== current.dateTime.getTime() ? changes.dateTime : undefined;
  if (newStart) {
    if (current.status === 'COMPLETED') {
      throw new ConflictError('A completed event cannot be rescheduled', 'EVENT_COMPLETED');
    }
    if (newStart <= now) throw new ValidationError('Event date must be in the future');
  }
  if (changes.totalSeats !== undefined && changes.totalSeats !== current.totalSeats) {
    const start = newStart ?? current.dateTime;
    if (start <= now) throw new ValidationError('Cannot change the capacity of an event that has already started');
  }
}

/** POST /events/{id}/add-seats: nobody can book a started event, so new seats make no sense (same 400 family). */
export function assertSeatsCanBeAdded(event: { dateTime: Date }, now: Date): void {
  if (event.dateTime <= now) throw new ValidationError('Cannot add seats to an event that has already started');
}

export interface StatusTransition {
  from: string;
  to: EventStatus;
  dateTime: Date;
  /** totalSeats - seatsAvailable: seats held by CONFIRMED bookings. */
  seatsBooked: number;
  now: Date;
}

/**
 * The event status state machine. Throws 409 for transitions the lifecycle never allows and 400 when the
 * event's start time does not fit (consistent with the existing "already started" 400s).
 */
export function assertStatusTransition({ from, to, dateTime, seatsBooked, now }: StatusTransition): void {
  if (from === to) return;
  if (from === 'COMPLETED') {
    throw new ConflictError('A completed event cannot change status', 'EVENT_COMPLETED');
  }
  if (to === 'PUBLISHED') {
    if (dateTime <= now) throw new ValidationError('Cannot publish an event that has already started');
    return;
  }
  if (to === 'DRAFT') {
    if (seatsBooked > 0) {
      throw new ConflictError(
        `Cannot unpublish an event while ${seatsBooked} seat${seatsBooked === 1 ? ' is' : 's are'} booked`,
        'EVENT_HAS_BOOKED_SEATS',
      );
    }
    return;
  }
  // to === 'COMPLETED'
  if (from !== 'PUBLISHED') {
    throw new ConflictError('Only a published event can be marked as completed', 'INVALID_STATUS_TRANSITION');
  }
  if (dateTime > now) {
    throw new ValidationError('An event can only be marked as completed after it has started');
  }
}
