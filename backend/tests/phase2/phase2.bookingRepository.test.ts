import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConflictError, NotFoundError, ValidationError } from '../../src/errors/AppError';
import {
  PrismaBookingRepository,
  type IdempotentBookTicketsParams,
} from '../../src/repositories/bookingRepository';
import { PrismaEventRepository, type CreateEventData } from '../../src/repositories/eventRepository';
import { IdempotencyKeyMismatchError } from '../../src/utils/idempotency';
import { createTestDb, type TestDb } from '../phase1/helpers/testDb';

const NOW = new Date('2030-01-01T00:00:00.000Z');
const HOUR = 3_600_000;
const at = (hours: number) => new Date(NOW.getTime() + hours * HOUR);

// Any property access means the guard let the request through to the database.
const untouchableDb = new Proxy(
  {},
  {
    get() {
      throw new Error('database must not be touched');
    },
  },
) as unknown as PrismaClient;

let db: TestDb;
let repo: PrismaBookingRepository;
let events: PrismaEventRepository;
let userId: string;
let otherUserId: string;
let seq = 0;

async function event(overrides: Partial<CreateEventData> = {}) {
  seq += 1;
  return events.create({
    code: `BK-${seq}`,
    name: `Show ${seq}`,
    venue: 'Hall',
    category: 'concert',
    dateTime: at(24 * 30),
    ticketPrice: 50_000,
    seatsAvailable: 10,
    ...overrides,
  });
}

const seatsLeft = async (eventId: string) =>
  (await db.prisma.event.findUniqueOrThrow({ where: { id: eventId } })).seatsAvailable;
const bookingCount = (eventId: string) => db.prisma.booking.count({ where: { eventId } });
const nextKey = () => `key-${(seq += 1)}`;

function idempotent(eventId: string, overrides: Partial<IdempotentBookTicketsParams> = {}): IdempotentBookTicketsParams {
  return { userId, eventId, tickets: 2, now: NOW, idempotencyKey: 'unset', keyExpiresAt: at(24), ...overrides };
}

beforeAll(async () => {
  db = await createTestDb();
  repo = new PrismaBookingRepository(db.prisma);
  events = new PrismaEventRepository(db.prisma);
  userId = (await db.prisma.user.create({ data: { name: 'U', email: 'u@example.com', passwordHash: 'h' } })).id;
  otherUserId = (await db.prisma.user.create({ data: { name: 'O', email: 'o@example.com', passwordHash: 'h' } })).id;
});
afterAll(async () => db.cleanup());

describe('max 10 tickets per booking', () => {
  it('11 tickets -> 400 before the database is touched (both booking paths)', async () => {
    const guarded = new PrismaBookingRepository(untouchableDb);
    await expect(guarded.bookTicketsAtomically({ userId: 'u', eventId: 'e', tickets: 11, now: NOW })).rejects.toThrow(
      /at most 10 tickets/,
    );
    await expect(
      guarded.bookTicketsIdempotent({ ...idempotent('e'), tickets: 11, idempotencyKey: 'k' }),
    ).rejects.toThrow(ValidationError);
  });

  it('10 tickets in one booking is fine', async () => {
    const ev = await event({ seatsAvailable: 20 });
    await repo.bookTicketsAtomically({ userId, eventId: ev.id, tickets: 10, now: NOW });
    expect(await seatsLeft(ev.id)).toBe(10);
  });
});

describe('only PUBLISHED events can be booked', () => {
  it('DRAFT -> 404 (drafts are invisible to users), seats untouched', async () => {
    const draft = await event({ status: 'DRAFT' });
    await expect(repo.bookTicketsAtomically({ userId, eventId: draft.id, tickets: 1, now: NOW })).rejects.toThrow(
      NotFoundError,
    );
    expect(await seatsLeft(draft.id)).toBe(10);
  });

  it('COMPLETED -> 400 "not open for booking", seats untouched', async () => {
    const done = await event();
    await db.prisma.event.update({ where: { id: done.id }, data: { status: 'COMPLETED' } }); // fixture shortcut
    await expect(repo.bookTicketsAtomically({ userId, eventId: done.id, tickets: 1, now: NOW })).rejects.toThrow(
      /not open for booking/,
    );
    expect(await seatsLeft(done.id)).toBe(10);
  });

  it('PUBLISHED but already started -> 400 with the existing message', async () => {
    const started = await event({ dateTime: at(-1) });
    await expect(repo.bookTicketsAtomically({ userId, eventId: started.id, tickets: 1, now: NOW })).rejects.toThrow(
      'Cannot book tickets for an event that has already started',
    );
  });
});

describe('idempotent booking (Idempotency-Key)', () => {
  it('the retry replays the SAME booking and does not take seats again', async () => {
    const ev = await event();
    const params = idempotent(ev.id, { idempotencyKey: nextKey() });

    const first = await repo.bookTicketsIdempotent(params);
    expect(first.replayed).toBe(false);
    expect(first.booking).toMatchObject({ eventId: ev.id, tickets: 2, status: 'CONFIRMED' });

    const retry = await repo.bookTicketsIdempotent(params);
    expect(retry).toEqual({ booking: first.booking, replayed: true });
    expect(await seatsLeft(ev.id)).toBe(8);
    expect(await bookingCount(ev.id)).toBe(1);
  });

  it('stores the key with its expiry, scoped to the user', async () => {
    const ev = await event();
    const key = nextKey();
    const { booking } = await repo.bookTicketsIdempotent(idempotent(ev.id, { idempotencyKey: key }));
    const row = await db.prisma.idempotencyKey.findUniqueOrThrow({ where: { userId_key: { userId, key } } });
    expect(row).toMatchObject({ bookingId: booking.id, expiresAt: at(24) });
    expect(row.requestHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    ['a different ticket count', { tickets: 3 }],
    ['a different event', { eventId: 'other-event' }],
  ])('same key with %s -> 422, nothing booked', async (_label, change) => {
    const ev = await event();
    const key = nextKey();
    await repo.bookTicketsIdempotent(idempotent(ev.id, { idempotencyKey: key }));

    await expect(repo.bookTicketsIdempotent({ ...idempotent(ev.id, { idempotencyKey: key }), ...change })).rejects.toThrow(
      IdempotencyKeyMismatchError,
    );
    expect(await seatsLeft(ev.id)).toBe(8);
    expect(await bookingCount(ev.id)).toBe(1);
  });

  it('keys are per user: the same key from another user is a separate booking', async () => {
    const ev = await event();
    const key = nextKey();
    const mine = await repo.bookTicketsIdempotent(idempotent(ev.id, { idempotencyKey: key }));
    const theirs = await repo.bookTicketsIdempotent(idempotent(ev.id, { idempotencyKey: key, userId: otherUserId }));
    expect(theirs.replayed).toBe(false);
    expect(theirs.booking.id).not.toBe(mine.booking.id);
    expect(await seatsLeft(ev.id)).toBe(6);
  });

  it('5 parallel requests with one key -> exactly one booking; every answer carries it', async () => {
    const ev = await event();
    const params = idempotent(ev.id, { idempotencyKey: nextKey() });
    const results = await Promise.all(Array.from({ length: 5 }, () => repo.bookTicketsIdempotent(params)));

    expect(new Set(results.map((result) => result.booking.id)).size).toBe(1);
    expect(results.filter((result) => !result.replayed)).toHaveLength(1);
    expect(await bookingCount(ev.id)).toBe(1);
    expect(await seatsLeft(ev.id)).toBe(8);
  });

  it('a failed attempt stores no key: once seats are added the same key books normally', async () => {
    const ev = await event({ seatsAvailable: 1 });
    const params = idempotent(ev.id, { idempotencyKey: nextKey() });
    await expect(repo.bookTicketsIdempotent(params)).rejects.toThrow('Not enough seats available');
    expect(await db.prisma.idempotencyKey.count({ where: { key: params.idempotencyKey } })).toBe(0);

    await events.addSeats(ev.id, 5);
    expect((await repo.bookTicketsIdempotent(params)).replayed).toBe(false);
  });

  it('an expired key is forgotten: the same key books again and now points at the new booking', async () => {
    const ev = await event();
    const key = nextKey();
    const first = await repo.bookTicketsIdempotent(idempotent(ev.id, { idempotencyKey: key, keyExpiresAt: at(1) }));
    const later = await repo.bookTicketsIdempotent(
      idempotent(ev.id, { idempotencyKey: key, now: at(2), keyExpiresAt: at(26) }),
    );
    expect(later.replayed).toBe(false);
    expect(later.booking.id).not.toBe(first.booking.id);
    const row = await db.prisma.idempotencyKey.findUniqueOrThrow({ where: { userId_key: { userId, key } } });
    expect(row.bookingId).toBe(later.booking.id);
  });

  it('housekeeping: expired keys (any user) are deleted after an idempotent booking', async () => {
    const ev = await event();
    const old = await repo.bookTicketsAtomically({ userId: otherUserId, eventId: ev.id, tickets: 1, now: NOW });
    await db.prisma.idempotencyKey.create({
      data: { userId: otherUserId, key: 'stale', requestHash: 'x', bookingId: old.id, expiresAt: at(-1) },
    });
    await repo.bookTicketsIdempotent(idempotent(ev.id, { idempotencyKey: nextKey() }));
    expect(await db.prisma.idempotencyKey.count({ where: { key: 'stale' } })).toBe(0);
  });

  it('the replay shows the booking as it is NOW (cancelled in between -> CANCELLED)', async () => {
    const ev = await event();
    const params = idempotent(ev.id, { idempotencyKey: nextKey() });
    const { booking } = await repo.bookTicketsIdempotent(params);
    await repo.cancelBookingAtomically({ userId, bookingId: booking.id, now: NOW });

    const replay = await repo.bookTicketsIdempotent(params);
    expect(replay.replayed).toBe(true);
    expect(replay.booking).toMatchObject({ id: booking.id, status: 'CANCELLED' });
    expect(await seatsLeft(ev.id)).toBe(10);
  });
});

describe('cancellation window', () => {
  async function bookedFor(start: Date) {
    const ev = await event({ dateTime: start });
    const booking = await repo.bookTicketsAtomically({ userId, eventId: ev.id, tickets: 2, now: NOW });
    return { ev, booking };
  }

  it('default: closes 24 hours before the start -> 400; booking and seats unchanged', async () => {
    const { ev, booking } = await bookedFor(at(23));
    const attempt = repo.cancelBookingAtomically({ userId, bookingId: booking.id, now: NOW });
    await expect(attempt).rejects.toThrow(ValidationError);
    await expect(repo.cancelBookingAtomically({ userId, bookingId: booking.id, now: NOW })).rejects.toThrow(
      /until 24 hours before the event starts \(deadline 2029-12-31T23:00:00\.000Z\)/,
    );
    expect((await db.prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status).toBe('CONFIRMED');
    expect(await seatsLeft(ev.id)).toBe(8);
  });

  it('open until just before the deadline, closed exactly at it', async () => {
    const open = await bookedFor(new Date(at(24).getTime() + 1));
    await expect(repo.cancelBookingAtomically({ userId, bookingId: open.booking.id, now: NOW })).resolves.toMatchObject({
      status: 'CANCELLED',
    });
    const closed = await bookedFor(at(24));
    await expect(repo.cancelBookingAtomically({ userId, bookingId: closed.booking.id, now: NOW })).rejects.toThrow(
      ValidationError,
    );
  });

  it('a custom cutoff is honoured; cutoffMs 0 keeps the old rule (until the start)', async () => {
    const { booking } = await bookedFor(at(30));
    await expect(
      repo.cancelBookingAtomically({ userId, bookingId: booking.id, now: NOW, cutoffMs: 48 * HOUR }),
    ).rejects.toThrow(/until 48 hours before/);

    const soon = await bookedFor(at(1));
    await expect(
      repo.cancelBookingAtomically({ userId, bookingId: soon.booking.id, now: NOW, cutoffMs: 0 }),
    ).resolves.toMatchObject({ status: 'CANCELLED' });
  });

  it('after the start the existing message is kept; ownership and double-cancel checks come first', async () => {
    const { booking } = await bookedFor(at(1));
    await expect(
      repo.cancelBookingAtomically({ userId, bookingId: booking.id, now: at(2), cutoffMs: 0 }),
    ).rejects.toThrow('Cannot cancel booking after the event has started');
    await expect(
      repo.cancelBookingAtomically({ userId: otherUserId, bookingId: booking.id, now: at(2) }),
    ).rejects.toThrow('You can only cancel your own bookings');

    const cancelled = await bookedFor(at(48));
    await repo.cancelBookingAtomically({ userId, bookingId: cancelled.booking.id, now: NOW });
    await expect(repo.cancelBookingAtomically({ userId, bookingId: cancelled.booking.id, now: at(47) })).rejects.toThrow(
      ConflictError,
    );
  });
});

describe('booking list', () => {
  it('the event summary carries imageUrl and status for the UI', async () => {
    const ev = await event({ imageUrl: 'https://cdn.example.com/p.jpg' });
    await repo.bookTicketsAtomically({ userId: otherUserId, eventId: ev.id, tickets: 1, now: NOW });
    const list = await repo.findByUserId(otherUserId);
    expect(list.find((booking) => booking.eventId === ev.id)?.event).toMatchObject({
      imageUrl: 'https://cdn.example.com/p.jpg',
      status: 'PUBLISHED',
    });
  });
});
