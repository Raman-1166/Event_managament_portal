import {
  EVENT_OWNER_ROLES,
  assertCanManageEvent,
  assertEventEditAllowed,
  assertSeatsCanBeAdded,
  assertVersionMatches,
  timeframeBounds,
  type EventStatus,
  type EventTimeframe,
} from '../config/eventRules';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors/AppError';
import type { AuditContext } from '../repositories/auditLogRepository';
import type {
  CreateEventData,
  EventListOptions,
  EventRecord,
  EventRepository,
  EventSearchFilters,
  EventWriteOptions,
  UpdateEventData,
} from '../repositories/eventRepository';
import type { AuthenticatedUser, Clock } from '../types/domain';
import { SystemClock } from '../utils/clock';
import type { Page, PageRequest } from '../utils/pagination';

/** Who is calling, and the version their If-Match carried (undefined = no precondition). */
export interface ManageContext {
  actor: AuthenticatedUser;
  expectedVersion?: number;
}

/** The owner is never part of the input: the creator owns the event (admins reassign it). */
export type CreateEventInput = Omit<CreateEventData, 'ownerId'>;

/** Search options: the list options plus the Upcoming / Past / All timeframe. */
export interface EventSearchOptions extends EventListOptions {
  when?: EventTimeframe;
}

function assertMayOwnEvents(actor: AuthenticatedUser): void {
  if (!(EVENT_OWNER_ROLES as readonly string[]).includes(actor.role)) {
    throw new ForbiddenError('Only organizers and admins can create events');
  }
}

export class EventService {
  constructor(
    private readonly eventRepo: EventRepository,
    private readonly clock: Clock = new SystemClock(),
  ) {}

  listUpcomingEvents(page: PageRequest, options: EventListOptions = {}): Promise<Page<EventRecord>> {
    return this.eventRepo.findUpcoming(this.clock.now(), page, options);
  }

  searchEvents(
    filters: EventSearchFilters,
    page: PageRequest,
    options: EventSearchOptions = {},
  ): Promise<Page<EventRecord>> {
    const { when, ...listOptions } = options;
    return this.eventRepo.search(
      { ...filters, ...timeframeBounds(when, this.clock.now()) },
      page,
      listOptions,
    );
  }

  /** GET /api/events/:id. Past events too (booking history links to them). */
  async getEventById(id: string): Promise<EventRecord> {
    const event = await this.eventRepo.findById(id);
    if (!event) {
      throw new NotFoundError('Event not found');
    }
    return event;
  }

  async createEvent(data: CreateEventInput, ctx?: ManageContext): Promise<EventRecord> {
    if (ctx) {
      assertMayOwnEvents(ctx.actor);
    }
    const now = this.clock.now();
    if (data.dateTime <= now) {
      throw new ValidationError('Event date must be in the future');
    }

    const code = data.code.trim();
    const existing = await this.eventRepo.findByCode(code);
    if (existing) {
      throw new ConflictError('Event code already exists', 'EVENT_CODE_TAKEN');
    }

    return this.eventRepo.create(
      {
        ...data,
        code,
        name: data.name.trim(),
        venue: data.venue.trim(),
        ownerId: ctx ? ctx.actor.id : null,
      },
      this.auditOptions(ctx, now),
    );
  }

  updateEvent(id: string, data: UpdateEventData, ctx?: ManageContext): Promise<EventRecord> {
    const now = this.clock.now();
    const nextData: UpdateEventData = { ...data };
    if (data.code !== undefined) {
      nextData.code = data.code.trim();
    }
    if (data.name !== undefined) {
      nextData.name = data.name.trim();
    }
    if (data.venue !== undefined) {
      nextData.venue = data.venue.trim();
    }

    return this.eventRepo.update(id, nextData, {
      guard: (current) => {
        this.assertManageable(current, ctx);
        assertEventEditAllowed({ current, changes: nextData, now });
      },
      ...this.auditOptions(ctx, now),
    });
  }

  updateEventStatus(id: string, status: EventStatus, ctx?: ManageContext): Promise<EventRecord> {
    const now = this.clock.now();
    return this.eventRepo.updateStatus(id, status, now, {
      guard: (current) => this.assertManageable(current, ctx),
      ...this.auditOptions(ctx, now),
    });
  }

  addSeats(id: string, seats: number, ctx?: ManageContext): Promise<EventRecord> {
    const now = this.clock.now();
    return this.eventRepo.addSeats(id, seats, {
      guard: (current) => {
        this.assertManageable(current, ctx);
        assertSeatsCanBeAdded(current, now);
      },
      ...this.auditOptions(ctx, now),
    });
  }

  deleteEvent(id: string, ctx?: ManageContext): Promise<void> {
    const now = this.clock.now();
    return this.eventRepo.delete(id, {
      guard: (current) => this.assertManageable(current, ctx),
      ...this.auditOptions(ctx, now),
    });
  }

  async changeOwner(id: string, ownerId: string | null, ctx: ManageContext): Promise<EventRecord> {
    if (ctx.actor.role !== 'ADMIN') {
      throw new ForbiddenError('Only an admin can change the owner of an event');
    }
    const now = this.clock.now();
    return this.eventRepo.changeOwner(id, ownerId, {
      guard: (current) => assertVersionMatches(current, ctx.expectedVersion),
      ...this.auditOptions(ctx, now),
    });
  }

  private assertManageable(current: EventRecord, ctx: ManageContext | undefined): void {
    if (!ctx) return;
    assertCanManageEvent(ctx.actor, current);
    assertVersionMatches(current, ctx.expectedVersion);
  }

  private auditOptions(ctx: ManageContext | undefined, at: Date): Pick<EventWriteOptions, 'audit'> {
    if (!ctx) return {};
    const audit: AuditContext = { actor: ctx.actor, at };
    return { audit };
  }
}
