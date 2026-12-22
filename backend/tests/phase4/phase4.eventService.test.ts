import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ForbiddenError, NotFoundError, PreconditionFailedError, ValidationError } from '../../src/errors/AppError';
import { PrismaBookingRepository } from '../../src/repositories/bookingRepository';
import { PrismaEventRepository } from '../../src/repositories/eventRepository';
import { EventService, type CreateEventInput, type ManageContext } from '../../src/services/eventService';
import { createTestDb, type TestDb } from '../phase1/helpers/testDb';
import { NOW, actorOf, clock, eventData, hoursFromNow, makeUser, type UserRow } from './helpers/fixtures';

let db: TestDb;
let prisma: PrismaClient;
let service: EventService;
let bookings: PrismaBookingRepository;
let admin: UserRow;
let organizer: UserRow;
let organizer2: UserRow;
let customer: UserRow;

beforeAll(async () => {
  db = await createTestDb();
  prisma = db.prisma;
  service = new EventService(new PrismaEventRepository(prisma), clock);
  bookings = new PrismaBookingRepository(prisma);
  admin = await makeUser(prisma, 'ADMIN');
  organizer = await makeUser(prisma, 'ORGANIZER');
  organizer2 = await makeUser(prisma, 'ORGANIZER');
  customer = await makeUser(prisma, 'USER');
});
afterAll(async () => db.cleanup());

const as = (user: UserRow, expectedVersion?: number): ManageContext =>
  expectedVersion === undefined ? { actor: actorOf(user) } : { actor: actorOf(user), expectedVersion };
const auditOf = (entityId: string) => prisma.auditLog.findMany({ where: { entityId }, orderBy: { createdAt: 'asc' } });
const rowOf = (id: string) => prisma.event.findUniqueOrThrow({ where: { id } });
/** What the API hands the service: everything but the owner (the caller becomes the owner). */
const input = (overrides: Partial<CreateEventInput> = {}): CreateEventInput => {
  const { ownerId: _ignored, ...data } = eventData(overrides);
  return data;
};
/** Moves an event's start (the API only creates future events). */
const startAt = (id: string, dateTime: Date) => prisma.event.update({ where: { id }, data: { dateTime } });

describe('create: the caller becomes the owner', () => {
  it('an ORGANIZER creates an event they own; the log names them, timestamped by the clock', async () => {
    const event = await service.createEvent(input(), as(organizer));
    expect(event).toMatchObject({ ownerId: organizer.id, version: 1 });
    const [entry] = await auditOf(event.id);
    expect(entry).toMatchObject({ action: 'EVENT_CREATED', actorId: organizer.id, actorRole: 'ORGANIZER' });
    expect(entry?.createdAt.toISOString()).toBe(NOW.toISOString());
  });

  it('an ADMIN-created event is owned by that admin', async () => {
    expect((await service.createEvent(input(), as(admin))).ownerId).toBe(admin.id);
  });

  it('duplicate code -> 409 EVENT_CODE_TAKEN on create and on update (message unchanged)', async () => {
    const first = await service.createEvent(input(), as(organizer));
    const second = await service.createEvent(input(), as(organizer));
    const expected = { statusCode: 409, code: 'EVENT_CODE_TAKEN', message: 'Event code already exists' };
    await expect(service.createEvent(input({ code: first.code }), as(organizer2))).rejects.toMatchObject(expected);
    await expect(service.updateEvent(second.id, { code: first.code }, as(organizer))).rejects.toMatchObject(expected);
  });

  // Defence in depth: the route already requires ADMIN|ORGANIZER; the service must not rely on that alone.
  it('a USER actor cannot create events (403 even if a route forgot the role check); nothing is stored', async () => {
    const data = input();
    await expect(service.createEvent(data, as(customer))).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    expect(await prisma.event.findUnique({ where: { code: data.code } })).toBeNull();
  });

  it('a past start date is still refused on create', async () => {
    await expect(service.createEvent(input({ dateTime: hoursFromNow(-1) }), as(admin))).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('ownership', () => {
  it("own event -> ok; someone else's PUBLISHED -> 403 NOT_EVENT_OWNER; someone else's DRAFT -> 404; ADMIN -> ok", async () => {
    const published = await service.createEvent(input(), as(organizer));
    const draft = await service.createEvent(input({ status: 'DRAFT' }), as(organizer));

    expect((await service.updateEvent(published.id, { name: 'Mine' }, as(organizer))).name).toBe('Mine');
    await expect(service.updateEvent(published.id, { name: 'Theirs' }, as(organizer2))).rejects.toMatchObject({
      statusCode: 403,
      code: 'NOT_EVENT_OWNER',
    });
    await expect(service.updateEvent(draft.id, { name: 'Theirs' }, as(organizer2))).rejects.toBeInstanceOf(NotFoundError);
    expect((await service.updateEvent(draft.id, { name: 'By admin' }, as(admin))).name).toBe('By admin');
  });

  it('every management action is owner-checked (status, add seats, delete)', async () => {
    const event = await service.createEvent(input(), as(organizer));
    await expect(service.updateEventStatus(event.id, 'DRAFT', as(organizer2))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.addSeats(event.id, 5, as(organizer2))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.deleteEvent(event.id, as(organizer2))).rejects.toBeInstanceOf(ForbiddenError);
    expect(await rowOf(event.id)).toMatchObject({ status: 'PUBLISHED', totalSeats: 10, version: 1 });

    expect((await service.updateEventStatus(event.id, 'DRAFT', as(organizer))).status).toBe('DRAFT');
    expect((await service.addSeats(event.id, 5, as(organizer))).totalSeats).toBe(15);
    await service.deleteEvent(event.id, as(organizer));
    expect((await auditOf(event.id)).map((entry) => entry.action)).toEqual([
      'EVENT_CREATED',
      'EVENT_STATUS_CHANGED',
      'EVENT_SEATS_ADDED',
      'EVENT_DELETED',
    ]);
  });

  it('an unassigned (legacy) event can only be managed by admins', async () => {
    const legacy = await new PrismaEventRepository(prisma).create(eventData({ ownerId: null }));
    await expect(service.updateEvent(legacy.id, { name: 'x' }, as(organizer))).rejects.toBeInstanceOf(ForbiddenError);
    expect((await service.updateEvent(legacy.id, { name: 'Adopted' }, as(admin))).name).toBe('Adopted');
  });

  it('changeOwner: the admin is the actor in the log', async () => {
    const event = await service.createEvent(input(), as(organizer));
    const moved = await service.changeOwner(event.id, organizer2.id, as(admin));
    expect(moved.ownerId).toBe(organizer2.id);
    expect((await auditOf(event.id)).at(-1)).toMatchObject({ action: 'EVENT_OWNER_CHANGED', actorId: admin.id });
    await expect(service.updateEvent(event.id, { name: 'x' }, as(organizer))).rejects.toBeInstanceOf(ForbiddenError);
  });

  // Defence in depth behind the admin-only route: not even the owner may hand an event over.
  it('changeOwner by an ORGANIZER -> 403, also for the owner themselves; nothing changes or is logged', async () => {
    const event = await service.createEvent(input(), as(organizer));
    for (const caller of [organizer, organizer2]) {
      await expect(service.changeOwner(event.id, organizer2.id, as(caller))).rejects.toMatchObject({
        statusCode: 403,
        message: 'Only an admin can change the owner of an event',
      });
    }
    expect(await rowOf(event.id)).toMatchObject({ ownerId: organizer.id, version: 1 });
    expect((await auditOf(event.id)).map((entry) => entry.action)).toEqual(['EVENT_CREATED']);
  });
});

describe('optimistic concurrency (If-Match -> expectedVersion)', () => {
  it('stale -> 412 and nothing changes; current -> ok and +1; absent -> ok (old clients)', async () => {
    const event = await service.createEvent(input(), as(organizer));
    expect((await service.updateEvent(event.id, { name: 'v2' }, as(organizer, 1))).version).toBe(2);
    await expect(service.updateEvent(event.id, { name: 'stale' }, as(organizer, 1))).rejects.toBeInstanceOf(
      PreconditionFailedError,
    );
    expect(await rowOf(event.id)).toMatchObject({ name: 'v2', version: 2 });
    expect((await service.updateEvent(event.id, { name: 'v3' }, as(organizer))).version).toBe(3);
  });

  it('applies to status, add seats, owner change and delete as well', async () => {
    const event = await service.createEvent(input({ status: 'DRAFT' }), as(organizer));
    await expect(service.updateEventStatus(event.id, 'PUBLISHED', as(organizer, 9))).rejects.toBeInstanceOf(PreconditionFailedError);
    await expect(service.addSeats(event.id, 1, as(organizer, 9))).rejects.toBeInstanceOf(PreconditionFailedError);
    await expect(service.changeOwner(event.id, organizer2.id, as(admin, 9))).rejects.toBeInstanceOf(PreconditionFailedError);
    await expect(service.deleteEvent(event.id, as(organizer, 9))).rejects.toBeInstanceOf(PreconditionFailedError);
    expect(await rowOf(event.id)).toMatchObject({ status: 'DRAFT', totalSeats: 10, ownerId: organizer.id, version: 1 });
    await service.deleteEvent(event.id, as(organizer, 1));
    expect(await prisma.event.findUnique({ where: { id: event.id } })).toBeNull();
  });

  it('authorization is decided before the version: a stranger with a stale version gets 403, not 412', async () => {
    const event = await service.createEvent(input(), as(organizer));
    await expect(service.updateEvent(event.id, { name: 'x' }, as(organizer2, 7))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('a stale version is reported before the edit rules (reload first, then fix)', async () => {
    const event = await service.createEvent(input(), as(organizer));
    await expect(
      service.updateEvent(event.id, { dateTime: hoursFromNow(-3) }, as(organizer, 5)),
    ).rejects.toBeInstanceOf(PreconditionFailedError);
  });
});

describe('edit guards', () => {
  it('a past or "now" start date on edit -> 400; re-sending the unchanged past date is fine', async () => {
    const event = await service.createEvent(input(), as(organizer));
    for (const dateTime of [hoursFromNow(-2), NOW]) {
      await expect(service.updateEvent(event.id, { dateTime }, as(organizer))).rejects.toThrow('Event date must be in the future');
    }
    await startAt(event.id, hoursFromNow(-2));
    const updated = await service.updateEvent(event.id, { name: 'Typo fixed', dateTime: hoursFromNow(-2) }, as(organizer));
    expect(updated.name).toBe('Typo fixed');
  });

  it('a completed event cannot be rescheduled -> 409 EVENT_COMPLETED', async () => {
    const event = await service.createEvent(input(), as(organizer));
    await startAt(event.id, hoursFromNow(-2));
    await service.updateEventStatus(event.id, 'COMPLETED', as(organizer));
    await expect(service.updateEvent(event.id, { dateTime: hoursFromNow(48) }, as(organizer))).rejects.toMatchObject({
      statusCode: 409,
      code: 'EVENT_COMPLETED',
    });
  });

  it('no capacity changes and no add-seats once the event has started (boundary: start = now)', async () => {
    for (const start of [hoursFromNow(-1), NOW]) {
      const event = await service.createEvent(input(), as(organizer));
      await startAt(event.id, start);
      await expect(service.addSeats(event.id, 5, as(organizer))).rejects.toThrow(
        'Cannot add seats to an event that has already started',
      );
      await expect(service.updateEvent(event.id, { totalSeats: 20 }, as(admin))).rejects.toThrow(
        'Cannot change the capacity of an event that has already started',
      );
      expect((await rowOf(event.id)).totalSeats).toBe(10);
    }
  });

  it('add seats on an upcoming draft is fine', async () => {
    const event = await service.createEvent(input({ status: 'DRAFT' }), as(organizer));
    expect((await service.addSeats(event.id, 5, as(organizer))).totalSeats).toBe(15);
  });

  it('delete with bookings -> 409 EVENT_HAS_BOOKINGS', async () => {
    const event = await service.createEvent(input(), as(organizer));
    await bookings.bookTicketsAtomically({ userId: customer.id, eventId: event.id, tickets: 1, now: NOW });
    await expect(service.deleteEvent(event.id, as(organizer))).rejects.toMatchObject({ code: 'EVENT_HAS_BOOKINGS' });
  });
});

describe('searchEvents: timeframe and owner scope', () => {
  it('when=upcoming | past | all is evaluated against the clock; ownerId passes through', async () => {
    const name = `Timeframe ${Date.now()}`;
    const past = await service.createEvent(input({ name }), as(organizer2));
    await startAt(past.id, hoursFromNow(-30));
    const upcoming = await service.createEvent(input({ name, dateTime: hoursFromNow(30) }), as(organizer2));
    const other = await service.createEvent(input({ name, dateTime: hoursFromNow(40) }), as(organizer));
    const page = { page: 1, pageSize: 10 };
    const ids = async (options: Parameters<EventService['searchEvents']>[2]) =>
      (await service.searchEvents({ name }, page, options)).items.map((event) => event.id);

    expect(await ids({ when: 'upcoming' })).toEqual([upcoming.id, other.id]);
    expect(await ids({ when: 'past' })).toEqual([past.id]);
    expect(await ids({ when: 'all' })).toEqual([past.id, upcoming.id, other.id]);
    expect(await ids({})).toEqual([past.id, upcoming.id, other.id]);
    expect(await ids({ when: 'upcoming', ownerId: organizer2.id })).toEqual([upcoming.id]);
  });
});
