import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_EVENT_CAPACITY } from '../../src/config/eventRules';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../src/errors/AppError';
import { PrismaBookingRepository } from '../../src/repositories/bookingRepository';
import { PrismaEventRepository, type CreateEventData } from '../../src/repositories/eventRepository';
import { createTestDb, FUTURE, PAST, type TestDb } from './helpers/testDb';

const NOW = new Date('2026-12-21T10:00:00.000Z');
let db: TestDb;
let prisma: PrismaClient;
let events: PrismaEventRepository;
let bookings: PrismaBookingRepository;
let seq = 0;

beforeAll(async () => {
  db = await createTestDb();
  prisma = db.prisma;
  events = new PrismaEventRepository(prisma);
  bookings = new PrismaBookingRepository(prisma);
});
afterAll(async () => db.cleanup());

function newEvent(overrides: Partial<CreateEventData> = {}) {
  seq += 1;
  return events.create({
    code: `EV-${seq}`,
    name: `Event ${seq}`,
    venue: 'Hall',
    category: 'concert',
    dateTime: FUTURE,
    ticketPrice: 50_000,
    seatsAvailable: 10,
    ...overrides,
  });
}

async function newUser() {
  seq += 1;
  return prisma.user.create({ data: { name: 'U', email: `u${seq}@example.com`, passwordHash: 'x', role: 'USER' } });
}

async function book(eventId: string, tickets: number) {
  const user = await newUser();
  return bookings.bookTicketsAtomically({ userId: user.id, eventId, tickets, now: NOW });
}

async function confirmedTickets(eventId: string) {
  const { _sum } = await prisma.booking.aggregate({
    _sum: { tickets: true },
    where: { eventId, status: 'CONFIRMED' },
  });
  return _sum.tickets ?? 0;
}

async function expectInvariant(eventId: string) {
  const event = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
  expect(event.seatsAvailable).toBeGreaterThanOrEqual(0);
  expect(event.totalSeats - event.seatsAvailable).toBe(await confirmedTickets(eventId));
  return event;
}

describe('create', () => {
  it('a new event starts with totalSeats = seatsAvailable and currency INR', async () => {
    const event = await newEvent({ seatsAvailable: 25 });
    expect(event).toMatchObject({ seatsAvailable: 25, totalSeats: 25, currency: 'INR' });
  });
});

describe('addSeats', () => {
  it('raises BOTH counters, so booked seats stay correct', async () => {
    const event = await newEvent({ seatsAvailable: 10 });
    await book(event.id, 3);
    const updated = await events.addSeats(event.id, 5);
    expect(updated).toMatchObject({ seatsAvailable: 12, totalSeats: 15 });
    await expectInvariant(event.id);
  });

  it('refuses to exceed the capacity cap (an Int32 overflow used to be a 500)', async () => {
    const event = await newEvent({ seatsAvailable: MAX_EVENT_CAPACITY - 1 });
    await expect(events.addSeats(event.id, 2)).rejects.toBeInstanceOf(ValidationError);
    expect(await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).toMatchObject({
      totalSeats: MAX_EVENT_CAPACITY - 1,
    });
  });

  it.each([0, -3, 1.5, Number.NaN])('rejects seats=%s before touching the database', async (seats) => {
    const event = await newEvent();
    await expect(events.addSeats(event.id, seats)).rejects.toBeInstanceOf(ValidationError);
  });

  it('unknown event -> NotFoundError', async () => {
    await expect(events.addSeats('missing', 1)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('update totalSeats (capacity)', () => {
  it('raising capacity raises seatsAvailable by the same amount', async () => {
    const event = await newEvent({ seatsAvailable: 10 });
    await book(event.id, 4);
    const updated = await events.update(event.id, { totalSeats: 16 });
    expect(updated).toMatchObject({ totalSeats: 16, seatsAvailable: 12 });
  });

  it('the F-08 scenario: bookings made after the admin loaded the form are NOT overwritten', async () => {
    const event = await newEvent({ seatsAvailable: 10 }); // admin sees 10/10, wants 3 more seats
    await book(event.id, 3); // meanwhile 3 seats are sold
    // Old API: PUT { seatsAvailable: 13 } -> 13 available, the 3 sold seats were silently re-sold.
    const updated = await events.update(event.id, { totalSeats: 13 });
    expect(updated).toMatchObject({ totalSeats: 13, seatsAvailable: 10 });
    await expectInvariant(event.id);
  });

  it('can shrink down to exactly the booked seats, not below (409, nothing changed)', async () => {
    const event = await newEvent({ seatsAvailable: 10 });
    await book(event.id, 6);
    await expect(events.update(event.id, { totalSeats: 5 })).rejects.toThrow(
      new ConflictError('Capacity cannot be lower than the 6 seats already booked', 'CAPACITY_BELOW_BOOKED'), // [PHASE 4] code
    );
    expect(await expectInvariant(event.id)).toMatchObject({ totalSeats: 10, seatsAvailable: 4 });
    expect(await events.update(event.id, { totalSeats: 6 })).toMatchObject({ totalSeats: 6, seatsAvailable: 0 });
  });

  it('details and capacity in one update; updatedAt moves', async () => {
    const event = await newEvent();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const updated = await events.update(event.id, { name: 'Renamed', totalSeats: 12 });
    expect(updated).toMatchObject({ name: 'Renamed', totalSeats: 12, seatsAvailable: 12 });
    expect(updated.updatedAt.getTime()).toBeGreaterThan(event.updatedAt.getTime());
  });

  it('a stray seatsAvailable reaching the repository is ignored (whitelist)', async () => {
    const event = await newEvent({ seatsAvailable: 10 });
    const sneaky = { name: 'X', seatsAvailable: 999 } as unknown as Parameters<typeof events.update>[1];
    expect(await events.update(event.id, sneaky)).toMatchObject({ name: 'X', seatsAvailable: 10, totalSeats: 10 });
  });

  it('rejects invalid totalSeats and unknown events', async () => {
    const event = await newEvent();
    await expect(events.update(event.id, { totalSeats: -1 })).rejects.toBeInstanceOf(ValidationError);
    await expect(events.update(event.id, { totalSeats: MAX_EVENT_CAPACITY + 1 })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(events.update('missing', { totalSeats: 5 })).rejects.toBeInstanceOf(NotFoundError);
    // [PHASE 4] update() now reads the row inside its transaction first: NotFoundError (404 'Event not found')
    // instead of Prisma's P2025 (which errorHandler turned into 404 'Resource not found').
    await expect(events.update('missing', { name: 'x' })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('under concurrent bookings + capacity changes the invariant always holds', async () => {
    const event = await newEvent({ seatsAvailable: 20 });
    const users = await Promise.all(Array.from({ length: 12 }, () => newUser()));
    const results = await Promise.allSettled([
      ...users.map((user) => bookings.bookTicketsAtomically({ userId: user.id, eventId: event.id, tickets: 2, now: NOW })),
      ...[25, 14, 30, 18].map((totalSeats) => events.update(event.id, { totalSeats })),
    ]);
    for (const result of results) {
      if (result.status === 'rejected') {
        // only business refusals: not enough seats (400) or capacity below booked (409) — never a 500
        expect(result.reason).toBeInstanceOf(AppError);
        expect([400, 409]).toContain((result.reason as AppError).statusCode);
      }
    }
    await expectInvariant(event.id);
  });
});

describe('pagination', () => {
  it('pages are stable when events share a start time (id breaks ties)', async () => {
    const tie = new Date('2031-06-01T18:00:00.000Z');
    const created = await Promise.all(Array.from({ length: 7 }, () => newEvent({ dateTime: tie, venue: 'Tie Arena' })));
    const seen: string[] = [];
    for (let page = 1; page <= 4; page += 1) {
      const result = await events.search({ venue: 'Tie Arena' }, { page, pageSize: 2 });
      expect(result.total).toBe(7);
      seen.push(...result.items.map((e) => e.id));
    }
    expect(seen).toHaveLength(7);
    expect(new Set(seen)).toEqual(new Set(created.map((e) => e.id)));
    // The contract is ORDER BY dateTime, id. SQLite alone would return ties in insertion order (which
    // is deterministic in SQLite, but not guaranteed by SQL, e.g. on Postgres).
    expect(seen).toEqual([...seen].sort());
  });

  it('findUpcoming pages only future events and counts them all', async () => {
    await newEvent({ dateTime: PAST, venue: 'Old Hall' });
    const all = await events.findUpcoming(NOW, { page: 1, pageSize: 100 });
    expect(all.items.every((e) => e.dateTime > NOW)).toBe(true);
    const first = await events.findUpcoming(NOW, { page: 1, pageSize: 3 });
    expect(first.items).toHaveLength(3);
    expect(first.total).toBe(all.total);
    const beyond = await events.findUpcoming(NOW, { page: 10_000, pageSize: 3 });
    expect(beyond).toEqual({ items: [], total: all.total });
  });
});
