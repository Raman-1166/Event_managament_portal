import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertVersionMatches } from '../../src/config/eventRules';
import { ForbiddenError, NotFoundError, PreconditionFailedError, ValidationError } from '../../src/errors/AppError';
import { PrismaBookingRepository } from '../../src/repositories/bookingRepository';
import { PrismaEventRepository, type EventRecord } from '../../src/repositories/eventRepository';
import { createTestDb, type TestDb } from '../phase1/helpers/testDb';
import { NOW, auditContext, eventData, hoursFromNow, makeUser, nextAt, type UserRow } from './helpers/fixtures';
import { interceptTx } from './helpers/racing';

let db: TestDb;
let prisma: PrismaClient;
let events: PrismaEventRepository;
let bookings: PrismaBookingRepository;
let admin: UserRow;
let organizer: UserRow;
let organizer2: UserRow;
let customer: UserRow;

beforeAll(async () => {
  db = await createTestDb();
  prisma = db.prisma;
  events = new PrismaEventRepository(prisma);
  bookings = new PrismaBookingRepository(prisma);
  admin = await makeUser(prisma, 'ADMIN');
  organizer = await makeUser(prisma, 'ORGANIZER');
  organizer2 = await makeUser(prisma, 'ORGANIZER');
  customer = await makeUser(prisma, 'USER');
});
afterAll(async () => db.cleanup());

const auditOf = (entityId: string) => prisma.auditLog.findMany({ where: { entityId }, orderBy: { createdAt: 'asc' } });
const rowOf = (id: string) => prisma.event.findUniqueOrThrow({ where: { id } });
const newEvent = (ownerId: string | null = organizer.id) => events.create(eventData({ ownerId }));

describe('create', () => {
  it('stores the owner, starts at version 1 and logs EVENT_CREATED with a full snapshot (same transaction)', async () => {
    const at = nextAt();
    const event = await events.create(eventData({ ownerId: organizer.id }), { audit: auditContext(organizer, at) });
    expect(event).toMatchObject({ ownerId: organizer.id, version: 1 });

    const [entry, ...rest] = await auditOf(event.id);
    expect(rest).toHaveLength(0);
    expect(entry).toMatchObject({
      action: 'EVENT_CREATED',
      entityType: 'EVENT',
      entityId: event.id,
      entityLabel: event.code,
      eventOwnerId: organizer.id,
      actorId: organizer.id,
      actorEmail: organizer.email,
      actorRole: 'ORGANIZER',
      before: null,
    });
    expect(entry?.createdAt.toISOString()).toBe(at.toISOString());
    expect(entry?.after).toEqual({
      code: event.code,
      name: event.name,
      venue: 'Main Hall',
      category: 'concert',
      dateTime: event.dateTime.toISOString(),
      ticketPrice: 50_000,
      currency: 'INR',
      totalSeats: 10,
      seatsAvailable: 10,
      description: null,
      imageUrl: null,
      status: 'PUBLISHED',
      ownerId: organizer.id,
    });
  });

  it('without an audit context nothing is logged (seed scripts, maintenance code)', async () => {
    const event = await events.create(eventData());
    expect(event.ownerId).toBeNull();
    expect(await auditOf(event.id)).toHaveLength(0);
  });
});

describe('update', () => {
  it('bumps the version and logs only the fields that changed (before -> after)', async () => {
    const event = await newEvent();
    const updated = await events.update(
      event.id,
      { name: 'Renamed', venue: event.venue, totalSeats: 12 },
      { audit: auditContext(admin) },
    );
    expect(updated).toMatchObject({ name: 'Renamed', totalSeats: 12, seatsAvailable: 12, version: 2 });
    const entry = (await auditOf(event.id)).at(-1);
    expect(entry).toMatchObject({ action: 'EVENT_UPDATED', actorId: admin.id, actorRole: 'ADMIN', eventOwnerId: organizer.id });
    expect(entry?.before).toEqual({ name: event.name, totalSeats: 10, seatsAvailable: 10 });
    expect(entry?.after).toEqual({ name: 'Renamed', totalSeats: 12, seatsAvailable: 12 });
  });

  it('dates are logged as ISO strings', async () => {
    const event = await newEvent();
    const dateTime = hoursFromNow(24 * 60);
    await events.update(event.id, { dateTime }, { audit: auditContext(organizer) });
    const entry = (await auditOf(event.id)).at(-1);
    expect(entry?.before).toEqual({ dateTime: event.dateTime.toISOString() });
    expect(entry?.after).toEqual({ dateTime: dateTime.toISOString() });
  });

  it('an update that changes nothing writes nothing: same version, same updatedAt, no log entry', async () => {
    const event = await newEvent();
    const result = await events.update(
      event.id,
      { name: event.name, dateTime: new Date(event.dateTime.getTime()), totalSeats: 10, description: null },
      { audit: auditContext(organizer) },
    );
    expect(result.version).toBe(1);
    expect((await rowOf(event.id)).updatedAt.getTime()).toBe(event.updatedAt.getTime());
    expect(await auditOf(event.id)).toHaveLength(0);
  });

  it('the guard sees the row read inside the transaction; when it throws nothing is written', async () => {
    const event = await newEvent();
    let seen: EventRecord | undefined;
    const guard = (current: EventRecord) => {
      seen = current;
      throw new ForbiddenError('nope', 'NOT_EVENT_OWNER');
    };
    await expect(events.update(event.id, { name: 'X' }, { guard, audit: auditContext(organizer2) })).rejects.toThrow(ForbiddenError);
    expect(seen).toMatchObject({ id: event.id, version: 1, ownerId: organizer.id });
    expect(await rowOf(event.id)).toMatchObject({ name: event.name, version: 1 });
    expect(await auditOf(event.id)).toHaveLength(0);
  });

  it('if the audit entry cannot be written, the event change is rolled back (one transaction)', async () => {
    const event = await newEvent();
    const failing = interceptTx(prisma, 'auditLog', 'create', () => {
      throw new Error('disk I/O error');
    });
    await expect(
      new PrismaEventRepository(failing).update(event.id, { name: 'Lost' }, { audit: auditContext(admin) }),
    ).rejects.toThrow('disk I/O error');
    expect(await rowOf(event.id)).toMatchObject({ name: event.name, version: 1 });
  });

  it('a management write landing between our read and our write is caught by the version compare-and-set', async () => {
    const event = await newEvent();
    const racing = interceptTx(prisma, 'event', 'updateMany', async (tx) => {
      await tx.event.update({ where: { id: event.id }, data: { name: 'Concurrent', version: { increment: 1 } } });
    });
    // The client saw version 1: after the retry the guard re-checks against the fresh row -> 412.
    await expect(
      new PrismaEventRepository(racing).update(
        event.id,
        { venue: 'Other Hall' },
        { guard: (current) => assertVersionMatches(current, 1), audit: auditContext(organizer) },
      ),
    ).rejects.toThrow(PreconditionFailedError);
    // The simulated concurrent write went through the same transaction, so it is rolled back together with
    // ours; what matters is that our write was refused (412 from the re-run guard) instead of applied.
    expect(await rowOf(event.id)).toMatchObject({ name: event.name, venue: 'Main Hall', version: 1 });
    expect(await auditOf(event.id)).toHaveLength(0);
  });

  it('without a precondition the write is retried on top of the concurrent one (nothing is lost)', async () => {
    const event = await newEvent();
    const racing = interceptTx(prisma, 'event', 'updateMany', async (tx) => {
      await tx.event.update({ where: { id: event.id }, data: { name: 'Concurrent', version: { increment: 1 } } });
    });
    const updated = await new PrismaEventRepository(racing).update(event.id, { venue: 'Other Hall' }, { audit: auditContext(admin) });
    expect(updated).toMatchObject({ name: 'Concurrent', venue: 'Other Hall', version: 3 });
  });

  it('capacity below the booked seats -> 409 CAPACITY_BELOW_BOOKED (message unchanged), nothing logged', async () => {
    const event = await newEvent();
    await bookings.bookTicketsAtomically({ userId: customer.id, eventId: event.id, tickets: 4, now: NOW });
    await expect(events.update(event.id, { totalSeats: 3 }, { audit: auditContext(admin) })).rejects.toMatchObject({
      statusCode: 409,
      code: 'CAPACITY_BELOW_BOOKED',
      message: 'Capacity cannot be lower than the 4 seats already booked',
    });
    expect(await auditOf(event.id)).toHaveLength(0);
  });

  it('unknown event -> 404 NotFoundError', async () => {
    await expect(events.update('missing', { name: 'x' })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('updateStatus / addSeats / delete', () => {
  it('a status change bumps the version and logs EVENT_STATUS_CHANGED; the same status again is a silent no-op', async () => {
    const event = await events.create(eventData({ ownerId: organizer.id, status: 'DRAFT' }));
    const published = await events.updateStatus(event.id, 'PUBLISHED', NOW, { audit: auditContext(organizer) });
    expect(published).toMatchObject({ status: 'PUBLISHED', version: 2 });
    const again = await events.updateStatus(event.id, 'PUBLISHED', NOW, { audit: auditContext(organizer) });
    expect(again.version).toBe(2);
    const entries = await auditOf(event.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ action: 'EVENT_STATUS_CHANGED', before: { status: 'DRAFT' }, after: { status: 'PUBLISHED' } });
  });

  it('add-seats bumps the version and logs both counters', async () => {
    const event = await newEvent();
    await bookings.bookTicketsAtomically({ userId: customer.id, eventId: event.id, tickets: 3, now: NOW });
    const updated = await events.addSeats(event.id, 5, { audit: auditContext(organizer) });
    expect(updated).toMatchObject({ totalSeats: 15, seatsAvailable: 12, version: 2 });
    expect((await auditOf(event.id)).at(-1)).toMatchObject({
      action: 'EVENT_SEATS_ADDED',
      before: { totalSeats: 10, seatsAvailable: 7 },
      after: { totalSeats: 15, seatsAvailable: 12 },
    });
  });

  it('add-seats still refuses to exceed the capacity cap, with the guard checked first', async () => {
    const event = await newEvent();
    await expect(events.addSeats(event.id, 999_991)).rejects.toBeInstanceOf(ValidationError);
    await expect(events.addSeats('missing', 1)).rejects.toBeInstanceOf(NotFoundError);
    const guard = () => {
      throw new ValidationError('Cannot add seats to an event that has already started');
    };
    await expect(events.addSeats(event.id, 1, { guard })).rejects.toThrow('already started');
    expect((await rowOf(event.id)).totalSeats).toBe(10);
  });

  it('delete logs EVENT_DELETED with the full snapshot, and the entry outlives the event', async () => {
    const event = await newEvent();
    await events.delete(event.id, { audit: auditContext(organizer) });
    expect(await prisma.event.findUnique({ where: { id: event.id } })).toBeNull();
    const [entry] = await auditOf(event.id);
    expect(entry).toMatchObject({ action: 'EVENT_DELETED', entityLabel: event.code, eventOwnerId: organizer.id, after: null });
    expect(entry?.before).toMatchObject({ code: event.code, status: 'PUBLISHED', totalSeats: 10, ownerId: organizer.id });
  });

  it('delete with any booking -> 409 EVENT_HAS_BOOKINGS (message unchanged); nothing deleted or logged', async () => {
    const event = await newEvent();
    const booking = await bookings.bookTicketsAtomically({ userId: customer.id, eventId: event.id, tickets: 1, now: NOW });
    await bookings.cancelBookingAtomically({ bookingId: booking.id, userId: customer.id, now: NOW });
    await expect(events.delete(event.id, { audit: auditContext(admin) })).rejects.toMatchObject({
      statusCode: 409,
      code: 'EVENT_HAS_BOOKINGS',
      message: 'Cannot delete an event that has existing bookings',
    });
    expect(await prisma.event.findUnique({ where: { id: event.id } })).not.toBeNull();
    expect(await auditOf(event.id)).toHaveLength(0);
  });

  it('a management write landing between our read and the delete is caught by the version compare-and-set', async () => {
    const event = await newEvent();
    const racing = interceptTx(prisma, 'event', 'deleteMany', async (tx) => {
      await tx.event.update({ where: { id: event.id }, data: { name: 'Concurrent', version: { increment: 1 } } });
    });
    // The client confirmed version 1: a row it has never seen must not be deleted -> the re-run guard says 412.
    await expect(
      new PrismaEventRepository(racing).delete(event.id, {
        guard: (current) => assertVersionMatches(current, 1),
        audit: auditContext(organizer),
      }),
    ).rejects.toThrow(PreconditionFailedError);
    expect(await rowOf(event.id)).toMatchObject({ name: event.name, version: 1 });
    expect(await auditOf(event.id)).toHaveLength(0);
  });

  it('without a precondition the delete is re-decided on the fresh row, and the log snapshots THAT row', async () => {
    const event = await newEvent();
    const racing = interceptTx(prisma, 'event', 'deleteMany', async (tx) => {
      await tx.event.update({ where: { id: event.id }, data: { name: 'Concurrent', version: { increment: 1 } } });
    });
    await new PrismaEventRepository(racing).delete(event.id, { audit: auditContext(admin) });
    expect(await prisma.event.findUnique({ where: { id: event.id } })).toBeNull();
    const [entry] = await auditOf(event.id);
    expect(entry).toMatchObject({ action: 'EVENT_DELETED', after: null });
    expect(entry?.before).toMatchObject({ name: 'Concurrent' });
  });

  it('bookings and cancellations do NOT bump the version (an admin form stays valid during sales)', async () => {
    const event = await newEvent();
    const booking = await bookings.bookTicketsAtomically({ userId: customer.id, eventId: event.id, tickets: 2, now: NOW });
    await bookings.cancelBookingAtomically({ bookingId: booking.id, userId: customer.id, now: NOW });
    expect((await rowOf(event.id)).version).toBe(1);
  });
});

describe('changeOwner', () => {
  it('to an ORGANIZER: owner and version change; logged with both emails and the PREVIOUS owner as eventOwnerId', async () => {
    const event = await newEvent();
    const updated = await events.changeOwner(event.id, organizer2.id, { audit: auditContext(admin) });
    expect(updated).toMatchObject({ ownerId: organizer2.id, version: 2 });
    expect((await auditOf(event.id)).at(-1)).toMatchObject({
      action: 'EVENT_OWNER_CHANGED',
      actorId: admin.id,
      eventOwnerId: organizer.id,
      before: { ownerId: organizer.id, ownerEmail: organizer.email },
      after: { ownerId: organizer2.id, ownerEmail: organizer2.email },
    });
  });

  it('null unassigns (admins only from then on); the same owner again is a no-op', async () => {
    const event = await newEvent();
    expect((await events.changeOwner(event.id, null, { audit: auditContext(admin) })).ownerId).toBeNull();
    const again = await events.changeOwner(event.id, null, { audit: auditContext(admin) });
    expect(again.version).toBe(2);
    expect(await auditOf(event.id)).toHaveLength(1);
  });

  it('the new owner must be an ORGANIZER or ADMIN (409 OWNER_ROLE_INVALID) and must exist (400)', async () => {
    const event = await newEvent();
    await expect(events.changeOwner(event.id, customer.id, { audit: auditContext(admin) })).rejects.toMatchObject({
      statusCode: 409,
      code: 'OWNER_ROLE_INVALID',
    });
    await expect(events.changeOwner(event.id, 'no-such-user', { audit: auditContext(admin) })).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(await rowOf(event.id)).toMatchObject({ ownerId: organizer.id, version: 1 });
    expect(await events.changeOwner(event.id, admin.id)).toMatchObject({ ownerId: admin.id });
  });
});

describe('owner and timeframe filters', () => {
  it('search and findUpcoming can be narrowed to one owner', async () => {
    const mine = await events.create(eventData({ ownerId: organizer2.id, name: 'Owner filter A' }));
    await events.create(eventData({ ownerId: organizer.id, name: 'Owner filter B' }));
    const found = await events.search({ name: 'Owner filter' }, { page: 1, pageSize: 10 }, { ownerId: organizer2.id });
    expect(found.items.map((e) => e.id)).toEqual([mine.id]);
    const upcoming = await events.findUpcoming(NOW, { page: 1, pageSize: 100 }, { ownerId: organizer2.id });
    expect(upcoming.items.every((e) => e.ownerId === organizer2.id)).toBe(true);
    expect(upcoming.items.map((e) => e.id)).toContain(mine.id);
  });

  it('ownerId null = only the unassigned events', async () => {
    const legacy = await events.create(eventData({ name: 'Unassigned probe' }));
    await events.create(eventData({ name: 'Unassigned probe', ownerId: organizer.id }));
    const found = await events.search({ name: 'Unassigned probe' }, { page: 1, pageSize: 10 }, { ownerId: null });
    expect(found.items.map((e) => e.id)).toEqual([legacy.id]);
  });

  it('startsAfter / startsAtOrBefore combine with dateFrom / dateTo', async () => {
    const name = 'Timeframe probe';
    const past = await events.create(eventData({ name }));
    await prisma.event.update({ where: { id: past.id }, data: { dateTime: hoursFromNow(-5) } });
    const atNow = await events.create(eventData({ name }));
    await prisma.event.update({ where: { id: atNow.id }, data: { dateTime: NOW } });
    const soon = await events.create(eventData({ name, dateTime: hoursFromNow(5) }));
    const later = await events.create(eventData({ name, dateTime: hoursFromNow(500) }));
    const page = { page: 1, pageSize: 10 };
    const ids = async (filters: Parameters<typeof events.search>[0]) =>
      (await events.search({ name, ...filters }, page)).items.map((e) => e.id);

    expect(await ids({ startsAfter: NOW })).toEqual([soon.id, later.id]);
    expect(await ids({ startsAtOrBefore: NOW })).toEqual([past.id, atNow.id]);
    expect(await ids({ startsAfter: NOW, dateTo: hoursFromNow(10) })).toEqual([soon.id]);
    expect(await ids({ startsAtOrBefore: NOW, dateFrom: hoursFromNow(-1) })).toEqual([atNow.id]);
    expect(await ids({})).toEqual([past.id, atNow.id, soon.id, later.id]);
  });
});
