import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EVENT_SORTS, type EventSort } from '../../src/config/eventRules';
import { ConflictError, NotFoundError, ValidationError } from '../../src/errors/AppError';
import { PrismaBookingRepository } from '../../src/repositories/bookingRepository';
import {
  PrismaEventRepository,
  type CreateEventData,
  type EventRecord,
} from '../../src/repositories/eventRepository';
import { createTestDb, type TestDb } from '../phase1/helpers/testDb';
import { interceptTx } from '../phase4/helpers/racing'; // [PHASE 4]

const NOW = new Date('2030-01-01T00:00:00.000Z');
const hoursFromNow = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
const ALL = { page: 1, pageSize: 100 };

let db: TestDb;
let events: PrismaEventRepository;
let bookings: PrismaBookingRepository;
let userId: string;
let seq = 0;

function eventData(overrides: Partial<CreateEventData> = {}): CreateEventData {
  seq += 1;
  return {
    code: `P2-${seq}`,
    name: `Show ${seq}`,
    venue: 'Main Hall',
    category: 'concert',
    dateTime: hoursFromNow(24 * 30),
    ticketPrice: 50_000,
    seatsAvailable: 10,
    ...overrides,
  };
}

const statusOf = async (id: string) => (await db.prisma.event.findUniqueOrThrow({ where: { id } })).status;

beforeAll(async () => {
  db = await createTestDb();
  events = new PrismaEventRepository(db.prisma);
  bookings = new PrismaBookingRepository(db.prisma);
  userId = (await db.prisma.user.create({ data: { name: 'U', email: 'u@example.com', passwordHash: 'h' } })).id;
});
afterAll(async () => db.cleanup());

describe('description, imageUrl and status', () => {
  it('create: description/imageUrl default to null, status to PUBLISHED (old clients unchanged)', async () => {
    const created = await events.create(eventData());
    expect(created).toMatchObject({ description: null, imageUrl: null, status: 'PUBLISHED' });
  });

  it('create: stores a DRAFT with description and imageUrl', async () => {
    const created = await events.create(
      eventData({ status: 'DRAFT', description: 'Live jazz.', imageUrl: 'https://cdn.example.com/jazz.jpg' }),
    );
    expect(await events.findById(created.id)).toMatchObject({
      status: 'DRAFT',
      description: 'Live jazz.',
      imageUrl: 'https://cdn.example.com/jazz.jpg',
    });
  });

  it('update: changes description/imageUrl, null clears them, and status can NOT be changed this way', async () => {
    const created = await events.create(eventData({ description: 'Old', imageUrl: 'https://cdn.example.com/a.jpg' }));
    expect(await events.update(created.id, { description: 'New' })).toMatchObject({ description: 'New' });
    expect(await events.update(created.id, { description: null, imageUrl: null })).toMatchObject({
      description: null,
      imageUrl: null,
    });
    // The field whitelist drops stray keys: status only moves through updateStatus (with its rules).
    await events.update(created.id, { name: 'Renamed', status: 'COMPLETED' } as never);
    expect(await statusOf(created.id)).toBe('PUBLISHED');
  });
});

describe('sorting', () => {
  const venue = 'Sort Hall';
  const rows: EventRecord[] = [];

  beforeAll(async () => {
    // Deliberate ties: same price (E1/E3), same start (E2/E3), same name (E2/E4), same createdAt (E2/E3).
    // Fixed ids in the OPPOSITE order of insertion for every tied pair: SQLite returns ties in insertion
    // order, so only a real `id` tie-breaker produces the expected order (random UUIDs made this flaky).
    const specs = [
      { id: 'sort-c', name: 'Bravo', ticketPrice: 20_000, dateTime: hoursFromNow(240), createdAt: hoursFromNow(-3) },
      { id: 'sort-d', name: 'Alpha', ticketPrice: 30_000, dateTime: hoursFromNow(480), createdAt: hoursFromNow(-1) },
      { id: 'sort-a', name: 'Charlie', ticketPrice: 20_000, dateTime: hoursFromNow(480), createdAt: hoursFromNow(-1) },
      { id: 'sort-b', name: 'Alpha', ticketPrice: 10_000, dateTime: hoursFromNow(120), createdAt: hoursFromNow(-2) },
    ];
    for (const { id, createdAt, ...spec } of specs) {
      const created = await events.create(eventData({ venue, ...spec }));
      rows.push(await db.prisma.event.update({ where: { id: created.id }, data: { id, createdAt } }));
    }
  });

  /** Reference order: the requested field, then id ascending as the tie-breaker. */
  function expectedOrder(sort: EventSort): string[] {
    const field = sort.replace(/^-/, '') as 'dateTime' | 'ticketPrice' | 'name' | 'createdAt';
    const direction = sort.startsWith('-') ? -1 : 1;
    const value = (row: EventRecord) => {
      const raw = row[field];
      return raw instanceof Date ? raw.getTime() : raw;
    };
    return [...rows]
      .sort((a, b) => {
        const [x, y] = [value(a), value(b)];
        if (x !== y) return (x < y ? -1 : 1) * direction;
        return a.id < b.id ? -1 : 1;
      })
      .map((row) => row.id);
  }

  it.each(EVENT_SORTS)('sort=%s orders by that field, ties broken by id', async (sort) => {
    const { items } = await events.search({ venue }, ALL, { sort });
    expect(items.map((event) => event.id)).toEqual(expectedOrder(sort));
  });

  it('the orders really differ (the fixture is not accidentally sorted)', () => {
    expect(new Set(EVENT_SORTS.map((sort) => expectedOrder(sort).join())).size).toBe(EVENT_SORTS.length);
  });

  it('no sort = dateTime ascending, exactly as in Phase 1', async () => {
    const { items } = await events.search({ venue }, ALL);
    expect(items.map((event) => event.id)).toEqual(expectedOrder('dateTime'));
  });

  it.each(['-ticketPrice', 'name'] as const)('pages of 1 with sort=%s never repeat or skip a tied event', async (sort) => {
    const seen: string[] = [];
    for (let page = 1; page <= rows.length; page += 1) {
      const { items } = await events.search({ venue }, { page, pageSize: 1 }, { sort });
      seen.push(...items.map((event) => event.id));
    }
    expect(seen).toEqual(expectedOrder(sort));
  });

  it('findUpcoming accepts a sort as well', async () => {
    const { items } = await events.findUpcoming(NOW, ALL, { sort: '-ticketPrice' });
    const mine = items.filter((event) => event.venue === venue).map((event) => event.id);
    expect(mine).toEqual(expectedOrder('-ticketPrice'));
  });
});

describe('status filter on lists', () => {
  it('only the requested statuses come back (with a matching total); no filter = every status', async () => {
    const venue = 'Status Hall';
    const draft = await events.create(eventData({ venue, status: 'DRAFT' }));
    const published = await events.create(eventData({ venue }));

    const visible = await events.search({ venue }, ALL, { statuses: ['PUBLISHED'] });
    expect(visible.total).toBe(1);
    expect(visible.items.map((event) => event.id)).toEqual([published.id]);

    expect((await events.search({ venue }, ALL)).total).toBe(2);

    const drafts = await events.findUpcoming(NOW, ALL, { statuses: ['DRAFT'] });
    const ids = drafts.items.map((event) => event.id);
    expect(ids).toContain(draft.id);
    expect(ids).not.toContain(published.id);
    expect(drafts.items.every((event) => event.status === 'DRAFT')).toBe(true);
  });
});

describe('updateStatus', () => {
  it('DRAFT -> PUBLISHED -> DRAFT while nothing is booked', async () => {
    const draft = await events.create(eventData({ status: 'DRAFT' }));
    expect(await events.updateStatus(draft.id, 'PUBLISHED', NOW)).toMatchObject({ status: 'PUBLISHED' });
    expect(await events.updateStatus(draft.id, 'DRAFT', NOW)).toMatchObject({ status: 'DRAFT' });
  });

  it('PUBLISHED -> DRAFT is refused while seats are booked, and allowed again once they are released', async () => {
    const event = await events.create(eventData());
    const booking = await bookings.bookTicketsAtomically({ userId, eventId: event.id, tickets: 2, now: NOW });

    await expect(events.updateStatus(event.id, 'DRAFT', NOW)).rejects.toThrow(ConflictError);
    await expect(events.updateStatus(event.id, 'DRAFT', NOW)).rejects.toThrow(/2 seats are booked/);
    expect(await statusOf(event.id)).toBe('PUBLISHED');

    await bookings.cancelBookingAtomically({ userId, bookingId: booking.id, now: NOW });
    expect(await events.updateStatus(event.id, 'DRAFT', NOW)).toMatchObject({ status: 'DRAFT' });
  });

  it('COMPLETED only once the event has started, and it is final', async () => {
    const upcoming = await events.create(eventData());
    await expect(events.updateStatus(upcoming.id, 'COMPLETED', NOW)).rejects.toThrow(ValidationError);

    const started = await events.create(eventData({ dateTime: hoursFromNow(-2) }));
    expect(await events.updateStatus(started.id, 'COMPLETED', NOW)).toMatchObject({ status: 'COMPLETED' });
    await expect(events.updateStatus(started.id, 'PUBLISHED', NOW)).rejects.toThrow(ConflictError);
    expect(await statusOf(started.id)).toBe('COMPLETED');
  });

  it('publishing a draft whose start has already passed -> 400', async () => {
    const stale = await events.create(eventData({ status: 'DRAFT', dateTime: hoursFromNow(-1) }));
    await expect(events.updateStatus(stale.id, 'PUBLISHED', NOW)).rejects.toThrow(/already started/);
    expect(await statusOf(stale.id)).toBe('DRAFT');
  });

  it('the same status again is a no-op (no write)', async () => {
    const event = await events.create(eventData());
    const before = await db.prisma.event.findUniqueOrThrow({ where: { id: event.id } });
    const after = await events.updateStatus(event.id, 'PUBLISHED', NOW);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
  });

  it('unknown event -> 404', async () => {
    await expect(events.updateStatus('missing', 'PUBLISHED', NOW)).rejects.toThrow(NotFoundError);
  });

  // [PHASE 4] updateStatus now reads, writes and audits in ONE interactive transaction. With SQLite a booking
  // in another transaction can no longer land between our read and our write (writers are serialized), so the
  // interleaving is simulated INSIDE the transaction: the booking's effect on the counters (what the
  // compare-and-set looks at) is written right before our UPDATE — read-committed semantics, as on Postgres.
  // Being part of the failed transaction, the simulated booking is rolled back with it.
  it('a booking landing between the read and the write makes the unpublish fail (never DRAFT with booked seats)', async () => {
    const event = await events.create(eventData());
    let fired = false;
    const racing = interceptTx(db.prisma, 'event', 'updateMany', async (tx) => {
      fired = true;
      await tx.event.update({ where: { id: event.id }, data: { seatsAvailable: { decrement: 1 } } });
    });

    await expect(new PrismaEventRepository(racing).updateStatus(event.id, 'DRAFT', NOW)).rejects.toThrow(
      /1 seat is booked/,
    );
    expect(fired).toBe(true);
    expect(await statusOf(event.id)).toBe('PUBLISHED');
  });
});
