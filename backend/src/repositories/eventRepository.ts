import { Prisma, type PrismaClient } from '@prisma/client';
import { EVENT_AUDIT_FIELDS, diffOf, snapshotOf } from '../config/auditRules'; // [P4]
import {
  DEFAULT_EVENT_SORT,
  EVENT_OWNER_ROLES, // [P4]
  MAX_EVENT_CAPACITY,
  assertStatusTransition,
  type CreatableEventStatus,
  type Currency,
  type EventSort,
  type EventStatus,
} from '../config/eventRules';
import { ConflictError, NotFoundError, ValidationError } from '../errors/AppError';
import type { EventCategory } from '../types/domain';
import { toSkipTake, type Page, type PageRequest } from '../utils/pagination';
import { containsInsensitive } from '../utils/prismaFilters';
import { runWithSqliteRetry } from '../utils/prismaTransaction'; // [P4] same retry wrapper as bookings
import { writeAuditEntry, type AuditContext, type AuditEntryInput } from './auditLogRepository'; // [P4]

export interface EventRecord {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: string;
  dateTime: Date;
  ticketPrice: number;
  /** ISO 4217 code; ticketPrice is in this currency's minor unit (paise for INR). */
  currency: string;
  seatsAvailable: number;
  /** Capacity. Invariant: totalSeats - seatsAvailable = tickets held by CONFIRMED bookings. */
  totalSeats: number;
  description: string | null;
  /** Absolute https URL of the poster/cover image (stored only, never fetched by the server). */
  imageUrl: string | null;
  /** DRAFT | PUBLISHED | COMPLETED (see EVENT_STATUSES). */
  status: string;
  /** [P4] The ORGANIZER/ADMIN who manages the event; null = unassigned (admins only). */
  ownerId: string | null;
  /** [P4] +1 on every management write (never on bookings). Clients send it back in If-Match. */
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateEventData {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  dateTime: Date;
  ticketPrice: number;
  /** Initial capacity: a new event starts with totalSeats = seatsAvailable. */
  seatsAvailable: number;
  /** Defaults to the column default ('INR'). */
  currency?: Currency;
  description?: string | null;
  imageUrl?: string | null;
  /** Defaults to the column default ('PUBLISHED'). */
  status?: CreatableEventStatus;
  /** [P4] Owner; the service sets it to the creator. Omitted/null = unassigned. */
  ownerId?: string | null;
}

/**
 * `seatsAvailable` cannot be set directly any more (a stale value overwrote concurrent bookings —
 * audit F-08). Change capacity with `totalSeats`; seatsAvailable then moves by the same delta.
 * `status` changes only through updateStatus(), which enforces the lifecycle rules.
 */
export type UpdateEventData = Partial<Omit<CreateEventData, 'seatsAvailable' | 'status' | 'ownerId'>> & {
  totalSeats?: number;
};

/**
 * [P4] Every management write reads the event, runs `guard`, writes it with a compare-and-set on `version`
 * and appends the audit entry — all in ONE transaction.
 */
export interface EventWriteOptions {
  /**
   * Runs on the row read inside the transaction, before anything is written (ownership, If-Match, time
   * rules). Throw to abort; it runs again on the fresh row if a concurrent write forces a retry.
   */
  guard?: (current: EventRecord) => void;
  /** Who and when, for the audit trail. Omitted = nothing is logged (seed scripts, maintenance code). */
  audit?: AuditContext;
}

export interface EventListOptions {
  /** Defaults to 'dateTime' (ascending), the Phase 1 order. */
  sort?: EventSort;
  /** Only events in these statuses; undefined = every status. */
  statuses?: readonly EventStatus[];
  /** [P4] Only events of this owner; null = unassigned events; undefined = any owner. */
  ownerId?: string | null;
}

export interface EventSearchFilters {
  name?: string;
  venue?: string;
  category?: EventCategory;
  dateFrom?: Date;
  dateTo?: Date;
  minPrice?: number;
  maxPrice?: number;
  /** [P4] Timeframe (?when=): starts strictly after this instant ("upcoming"). */
  startsAfter?: Date;
  /** [P4] Timeframe (?when=): started at or before this instant ("past"). */
  startsAtOrBefore?: Date;
}

export interface EventRepository {
  create(data: CreateEventData, options?: Pick<EventWriteOptions, 'audit'>): Promise<EventRecord>;
  findById(id: string): Promise<EventRecord | null>;
  findByCode(code: string): Promise<EventRecord | null>;
  findUpcoming(now: Date, page: PageRequest, options?: EventListOptions): Promise<Page<EventRecord>>;
  search(filters: EventSearchFilters, page: PageRequest, options?: EventListOptions): Promise<Page<EventRecord>>;
  update(id: string, data: UpdateEventData, options?: EventWriteOptions): Promise<EventRecord>;
  updateStatus(id: string, status: EventStatus, now: Date, options?: EventWriteOptions): Promise<EventRecord>;
  addSeats(id: string, seats: number, options?: EventWriteOptions): Promise<EventRecord>;
  delete(id: string, options?: EventWriteOptions): Promise<void>;
  /** [P4] null = unassign. The new owner must be an ORGANIZER or ADMIN. */
  changeOwner(id: string, ownerId: string | null, options?: EventWriteOptions): Promise<EventRecord>;
  hasBookings(eventId: string): Promise<boolean>;
}

function buildRangeFilter<T>(min?: T, max?: T): { gte?: T; lte?: T } | undefined {
  if (min === undefined && max === undefined) {
    return undefined;
  }
  return {
    ...(min !== undefined ? { gte: min } : {}),
    ...(max !== undefined ? { lte: max } : {}),
  };
}

/**
 * `id` breaks ties for every sort, so offset pages never repeat or skip events that share a start time,
 * a price or a name. Note: `name` uses the database collation (SQLite: case-sensitive, 'Z' < 'a').
 */
const SORT_ORDERS: Record<EventSort, Prisma.EventOrderByWithRelationInput[]> = {
  dateTime: [{ dateTime: 'asc' }, { id: 'asc' }],
  '-dateTime': [{ dateTime: 'desc' }, { id: 'asc' }],
  ticketPrice: [{ ticketPrice: 'asc' }, { id: 'asc' }],
  '-ticketPrice': [{ ticketPrice: 'desc' }, { id: 'asc' }],
  name: [{ name: 'asc' }, { id: 'asc' }],
  '-name': [{ name: 'desc' }, { id: 'asc' }],
  createdAt: [{ createdAt: 'asc' }, { id: 'asc' }],
  '-createdAt': [{ createdAt: 'desc' }, { id: 'asc' }],
};

function statusFilter(options: EventListOptions): Prisma.EventWhereInput {
  return options.statuses ? { status: { in: [...options.statuses] } } : {};
}

/** [P4] ownerId null matches unassigned events (IS NULL). */
function ownerFilter(options: EventListOptions): Prisma.EventWhereInput {
  return options.ownerId !== undefined ? { ownerId: options.ownerId } : {};
}

/**
 * [P4] A concurrent write (another admin, or a booking for capacity/status decisions) makes our decision
 * stale: re-read inside the transaction, run the guard again and retry a few times.
 */
const WRITE_ATTEMPTS = 3;
const concurrentUpdate = (message = 'Event was changed concurrently, please retry') =>
  new ConflictError(message, 'CONCURRENT_UPDATE');

const capacityBelowBooked = (booked: number) =>
  new ConflictError(
    `Capacity cannot be lower than the ${booked} seat${booked === 1 ? '' : 's'} already booked`,
    'CAPACITY_BELOW_BOOKED',
  );

/** [P4] The only unique column of Event is `code`; the race loser gets the same answer as the pre-check. */
function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function translateCodeConflict(error: unknown): never {
  if (isUniqueViolation(error)) throw new ConflictError('Event code already exists', 'EVENT_CODE_TAKEN');
  throw error;
}

function eventEntry(
  action: AuditEntryInput['action'],
  event: EventRecord,
  change: Pick<AuditEntryInput, 'before' | 'after'>,
  eventOwnerId: string | null = event.ownerId,
): AuditEntryInput {
  return { action, entityType: 'EVENT', entityId: event.id, entityLabel: event.code, eventOwnerId, ...change };
}

async function findExisting(tx: Prisma.TransactionClient, id: string): Promise<EventRecord> {
  const event = await tx.event.findUnique({ where: { id } });
  if (!event) throw new NotFoundError('Event not found');
  return event;
}

function assertCapacity(totalSeats: number): void {
  if (!Number.isSafeInteger(totalSeats) || totalSeats < 0 || totalSeats > MAX_EVENT_CAPACITY) {
    throw new ValidationError(`totalSeats must be a whole number between 0 and ${MAX_EVENT_CAPACITY}`);
  }
}

function assertSeatIncrement(seats: number): void {
  if (!Number.isSafeInteger(seats) || seats < 1 || seats > MAX_EVENT_CAPACITY) {
    throw new ValidationError(`seats must be a whole number between 1 and ${MAX_EVENT_CAPACITY}`);
  }
}

/** [P4] Plain values only, so the same object is both the Prisma `data` and the proposed new state. */
type EventDetailFields = Partial<
  Pick<EventRecord, 'code' | 'name' | 'venue' | 'category' | 'dateTime' | 'ticketPrice' | 'currency' | 'description' | 'imageUrl'>
>;

/** Whitelists the plain columns, so stray keys (e.g. seatsAvailable, ownerId) never reach Prisma. */
function detailFields(data: UpdateEventData): EventDetailFields {
  const { code, name, venue, category, dateTime, ticketPrice, currency, description, imageUrl } = data;
  const fields: EventDetailFields = {
    code,
    name,
    venue,
    category,
    dateTime,
    ticketPrice,
    currency,
    description, // null clears it; only undefined is dropped below
    imageUrl,
  };
  for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
    if (fields[key] === undefined) delete fields[key];
  }
  return fields;
}

export class PrismaEventRepository implements EventRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(data: CreateEventData, options: Pick<EventWriteOptions, 'audit'> = {}): Promise<EventRecord> {
    const {
      code,
      name,
      venue,
      category,
      dateTime,
      ticketPrice,
      seatsAvailable,
      currency,
      description,
      imageUrl,
      status,
      ownerId,
    } = data;
    return this.inTransaction(async (tx) => {
      const event = await tx.event.create({
        data: {
          code,
          name,
          venue,
          category,
          dateTime,
          ticketPrice,
          seatsAvailable,
          totalSeats: seatsAvailable,
          ...(currency !== undefined ? { currency } : {}),
          ...(description !== undefined ? { description } : {}),
          ...(imageUrl !== undefined ? { imageUrl } : {}),
          ...(status !== undefined ? { status } : {}),
          ...(ownerId !== undefined ? { ownerId } : {}),
        },
      });
      if (options.audit) {
        const after = snapshotOf(event, EVENT_AUDIT_FIELDS);
        await writeAuditEntry(tx, options.audit, eventEntry('EVENT_CREATED', event, { before: null, after }));
      }
      return event;
    }).catch(translateCodeConflict);
  }

  findById(id: string): Promise<EventRecord | null> {
    return this.prisma.event.findUnique({ where: { id } });
  }

  findByCode(code: string): Promise<EventRecord | null> {
    return this.prisma.event.findUnique({ where: { code } });
  }

  findUpcoming(now: Date, page: PageRequest, options: EventListOptions = {}): Promise<Page<EventRecord>> {
    return this.findPage({ dateTime: { gt: now }, ...statusFilter(options), ...ownerFilter(options) }, page, options.sort);
  }

  search(filters: EventSearchFilters, page: PageRequest, options: EventListOptions = {}): Promise<Page<EventRecord>> {
    const where: Prisma.EventWhereInput = {
      ...statusFilter(options),
      ...ownerFilter(options),
      ...(filters.name ? { name: containsInsensitive(filters.name) } : {}),
      ...(filters.venue ? { venue: containsInsensitive(filters.venue) } : {}),
      ...(filters.category ? { category: filters.category } : {}),
    };

    // [P4] dateFrom/dateTo and the timeframe bounds can overlap: AND them instead of merging one object.
    const dateConditions: Prisma.EventWhereInput[] = [];
    const dateRange = buildRangeFilter(filters.dateFrom, filters.dateTo);
    if (dateRange) dateConditions.push({ dateTime: dateRange });
    if (filters.startsAfter) dateConditions.push({ dateTime: { gt: filters.startsAfter } });
    if (filters.startsAtOrBefore) dateConditions.push({ dateTime: { lte: filters.startsAtOrBefore } });
    if (dateConditions.length > 0) {
      where.AND = dateConditions;
    }

    const priceRange = buildRangeFilter(filters.minPrice, filters.maxPrice);
    if (priceRange) {
      where.ticketPrice = priceRange;
    }

    return this.findPage(where, page, options.sort);
  }

  /**
   * [P4] Read -> guard -> compare-and-set on `version` -> audit, in one transaction. Only the fields that
   * really change are written and logged; a request that changes nothing writes nothing (same version).
   * Capacity (totalSeats) moves seatsAvailable by the same delta AT WRITE TIME, so concurrent bookings are
   * never overwritten (audit F-08), and it can never drop below the seats already booked.
   */
  async update(id: string, data: UpdateEventData, options: EventWriteOptions = {}): Promise<EventRecord> {
    const details = detailFields(data);
    const { totalSeats } = data;
    if (totalSeats !== undefined) assertCapacity(totalSeats);

    return this.inTransaction(async (tx) => {
      for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
        const current = await findExisting(tx, id);
        options.guard?.(current);
        const delta = totalSeats === undefined ? 0 : totalSeats - current.totalSeats;
        const proposed: EventRecord = {
          ...current,
          ...details,
          ...(totalSeats !== undefined ? { totalSeats, seatsAvailable: current.seatsAvailable + delta } : {}),
        };
        const change = diffOf(current, proposed, EVENT_AUDIT_FIELDS);
        if (Object.keys(change.after).length === 0) {
          return current; // nothing changes: no write, no new version, no log entry
        }
        if (current.seatsAvailable + delta < 0) {
          throw capacityBelowBooked(current.totalSeats - current.seatsAvailable);
        }
        const { count } = await tx.event.updateMany({
          where: {
            id,
            version: current.version,
            ...(totalSeats !== undefined
              ? { totalSeats: current.totalSeats, seatsAvailable: { gte: Math.max(0, -delta) } }
              : {}),
          },
          data: {
            ...details,
            ...(totalSeats !== undefined ? { totalSeats, seatsAvailable: { increment: delta } } : {}),
            version: { increment: 1 },
          },
        });
        if (count === 1) {
          const updated = await findExisting(tx, id);
          if (options.audit) await writeAuditEntry(tx, options.audit, eventEntry('EVENT_UPDATED', current, change));
          return updated;
        }
        // Someone else wrote first (a management write bumped the version, or bookings took the seats we
        // needed to shrink capacity): loop, re-read and decide again.
      }
      throw concurrentUpdate(
        totalSeats !== undefined ? 'Event capacity was changed concurrently, please retry' : undefined,
      );
    }).catch(translateCodeConflict);
  }

  async updateStatus(id: string, status: EventStatus, now: Date, options: EventWriteOptions = {}): Promise<EventRecord> {
    return this.inTransaction(async (tx) => {
      for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
        const current = await findExisting(tx, id);
        options.guard?.(current);
        if (current.status === status) {
          return current; // no-op: nothing to write
        }
        assertStatusTransition({
          from: current.status,
          to: status,
          dateTime: current.dateTime,
          seatsBooked: current.totalSeats - current.seatsAvailable,
          now,
        });
        // Compare-and-set on everything the decision was based on: bookings do not bump the version, so the
        // seat counters stay in the condition (a booking while unpublishing must make the unpublish fail).
        const { count } = await tx.event.updateMany({
          where: {
            id,
            version: current.version,
            status: current.status,
            dateTime: current.dateTime,
            seatsAvailable: current.seatsAvailable,
            totalSeats: current.totalSeats,
          },
          data: { status, version: { increment: 1 } },
        });
        if (count === 1) {
          const updated = await findExisting(tx, id);
          if (options.audit) {
            const change = { before: { status: current.status }, after: { status } };
            await writeAuditEntry(tx, options.audit, eventEntry('EVENT_STATUS_CHANGED', current, change));
          }
          return updated;
        }
      }
      throw concurrentUpdate();
    });
  }

  async addSeats(id: string, seats: number, options: EventWriteOptions = {}): Promise<EventRecord> {
    assertSeatIncrement(seats);
    return this.inTransaction(async (tx) => {
      for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
        const current = await findExisting(tx, id);
        options.guard?.(current);
        if (current.totalSeats > MAX_EVENT_CAPACITY - seats) {
          throw new ValidationError(`Event capacity cannot exceed ${MAX_EVENT_CAPACITY} seats`);
        }
        // Both counters move together (the invariant holds), capped so neither can overflow Int32.
        const { count } = await tx.event.updateMany({
          where: { id, version: current.version, totalSeats: { lte: MAX_EVENT_CAPACITY - seats } },
          data: { seatsAvailable: { increment: seats }, totalSeats: { increment: seats }, version: { increment: 1 } },
        });
        if (count === 1) {
          const updated = await findExisting(tx, id);
          if (options.audit) {
            const proposed = { ...current, totalSeats: current.totalSeats + seats, seatsAvailable: current.seatsAvailable + seats };
            const change = diffOf(current, proposed, EVENT_AUDIT_FIELDS);
            await writeAuditEntry(tx, options.audit, eventEntry('EVENT_SEATS_ADDED', current, change));
          }
          return updated;
        }
      }
      throw concurrentUpdate();
    });
  }

  /** [P4] Refuses (409) while any booking exists, in the same transaction as the delete; the entry outlives the event. */
  async delete(id: string, options: EventWriteOptions = {}): Promise<void> {
    const hasBookingsConflict = () =>
      new ConflictError('Cannot delete an event that has existing bookings', 'EVENT_HAS_BOOKINGS');
    await this.inTransaction(async (tx) => {
      for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
        const current = await findExisting(tx, id);
        options.guard?.(current);
        if ((await tx.booking.count({ where: { eventId: id } })) > 0) throw hasBookingsConflict();
        const { count } = await tx.event.deleteMany({ where: { id, version: current.version } });
        if (count === 1) {
          if (options.audit) {
            const before = snapshotOf(current, EVENT_AUDIT_FIELDS);
            await writeAuditEntry(tx, options.audit, eventEntry('EVENT_DELETED', current, { before, after: null }));
          }
          return;
        }
      }
      throw concurrentUpdate();
    }).catch((error: unknown) => {
      // A booking that commits between the count and the delete trips the foreign key instead.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') throw hasBookingsConflict();
      throw error;
    });
  }

  async changeOwner(id: string, ownerId: string | null, options: EventWriteOptions = {}): Promise<EventRecord> {
    return this.inTransaction(async (tx) => {
      for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
        const current = await findExisting(tx, id);
        options.guard?.(current);
        const newOwner =
          ownerId === null
            ? null
            : await tx.user.findUnique({ where: { id: ownerId }, select: { id: true, email: true, role: true } });
        if (ownerId !== null && !newOwner) throw new ValidationError('ownerId does not match any user');
        if (newOwner && !(EVENT_OWNER_ROLES as readonly string[]).includes(newOwner.role)) {
          throw new ConflictError(
            `Only an ORGANIZER or ADMIN can own events; this user is a ${newOwner.role}`,
            'OWNER_ROLE_INVALID',
          );
        }
        if (current.ownerId === ownerId) {
          return current; // same owner: nothing to write
        }
        const { count } = await tx.event.updateMany({
          where: { id, version: current.version },
          data: { ownerId, version: { increment: 1 } },
        });
        if (count === 1) {
          const updated = await findExisting(tx, id);
          if (options.audit) {
            const previous = current.ownerId
              ? await tx.user.findUnique({ where: { id: current.ownerId }, select: { email: true } })
              : null;
            const change = {
              before: { ownerId: current.ownerId, ownerEmail: previous?.email ?? null },
              after: { ownerId, ownerEmail: newOwner?.email ?? null },
            };
            // eventOwnerId = the PREVIOUS owner: they keep seeing the handover; the new owner sees it as the
            // history of an event they own now.
            await writeAuditEntry(tx, options.audit, eventEntry('EVENT_OWNER_CHANGED', current, change, current.ownerId));
          }
          return updated;
        }
      }
      throw concurrentUpdate();
    });
  }

  async hasBookings(eventId: string): Promise<boolean> {
    const count = await this.prisma.booking.count({ where: { eventId } });
    return count > 0;
  }

  private async findPage(
    where: Prisma.EventWhereInput,
    page: PageRequest,
    sort: EventSort = DEFAULT_EVENT_SORT,
  ): Promise<Page<EventRecord>> {
    // One read transaction: total and items come from the same snapshot.
    const [total, items] = await this.prisma.$transaction([
      this.prisma.event.count({ where }),
      this.prisma.event.findMany({ where, orderBy: SORT_ORDERS[sort], ...toSkipTake(page) }),
    ]);
    return { items, total };
  }

  /** [P4] Interactive transaction with the same SQLite busy/lock retry the booking repository uses. */
  private inTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return runWithSqliteRetry(() => this.prisma.$transaction(fn));
  }
}
