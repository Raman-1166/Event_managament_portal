import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaBookingRepository } from '../../src/repositories/bookingRepository';
import { PrismaEventRepository } from '../../src/repositories/eventRepository';
import { applyMigrationFiles, createTestDb, migrationFiles, type TestDb } from '../phase1/helpers/testDb';

const PHASE2_MIGRATION = '_phase2_event_details_status_idempotency';
const ms = Date.parse('2030-01-15T18:30:00.000Z');
const updatedMs = Date.parse('2026-12-01T10:00:00.000Z');
let db: TestDb;

beforeAll(async () => {
  const files = migrationFiles();
  const phase2 = files.findIndex((file) => file.includes(PHASE2_MIGRATION));
  expect(phase2).toBeGreaterThan(0);

  // Database as it is after Phase 1, with real-looking data in it.
  db = await createTestDb({ migrations: files.slice(0, phase2) });
  const sql = (statement: string) => db.prisma.$executeRawUnsafe(statement);
  await sql(`INSERT INTO "User" (id, name, email, passwordHash, role, createdAt) VALUES ('u1', 'U', 'u@x.com', 'h', 'USER', ${ms})`);
  for (const [id, code, seats, total] of [['eA', 'JAZZ-01', 7, 10], ['eB', 'ROCK-01', 50, 50]] as const) {
    await sql(`INSERT INTO "Event" (id, code, name, venue, category, dateTime, ticketPrice, seatsAvailable, totalSeats, currency, createdAt, updatedAt)
               VALUES ('${id}', '${code}', '${code}', 'Hall', 'concert', ${ms}, 50000, ${seats}, ${total}, 'INR', ${updatedMs}, ${updatedMs})`);
  }
  await sql(`INSERT INTO "Booking" (id, userId, eventId, tickets, totalPrice, bookedAt, status, cancelledAt)
             VALUES ('b1', 'u1', 'eA', 3, 150000, ${updatedMs}, 'CONFIRMED', NULL)`);

  await applyMigrationFiles(db.prisma, files.slice(phase2)); // Phase 2 and anything after it
});
afterAll(async () => db.cleanup());

describe('Phase 2 migration on existing data', () => {
  it('existing events become PUBLISHED with no description/image; every other column is kept', async () => {
    const rows = await db.prisma.event.findMany({ orderBy: { code: 'asc' } });
    expect(rows.map(({ code, status, description, imageUrl, seatsAvailable, totalSeats, currency }) => ({
      code, status, description, imageUrl, seatsAvailable, totalSeats, currency,
    }))).toEqual([
      { code: 'JAZZ-01', status: 'PUBLISHED', description: null, imageUrl: null, seatsAvailable: 7, totalSeats: 10, currency: 'INR' },
      { code: 'ROCK-01', status: 'PUBLISHED', description: null, imageUrl: null, seatsAvailable: 50, totalSeats: 50, currency: 'INR' },
    ]);
    expect(rows[0]?.updatedAt.getTime()).toBe(updatedMs);
  });

  it('keeps bookings attached and foreign keys valid after the table rebuild', async () => {
    expect(await db.prisma.booking.count({ where: { event: { code: 'JAZZ-01' } } })).toBe(1);
    expect(await db.prisma.$queryRawUnsafe('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('existing events stay visible to users and bookable with the new code', async () => {
    const events = new PrismaEventRepository(db.prisma);
    const visible = await events.search({}, { page: 1, pageSize: 10 }, { statuses: ['PUBLISHED'] });
    expect(visible.total).toBe(2);
    const booking = await new PrismaBookingRepository(db.prisma).bookTicketsAtomically({
      userId: 'u1',
      eventId: 'eB',
      tickets: 2,
      now: new Date(ms - 86_400_000 * 10),
    });
    expect(booking.status).toBe('CONFIRMED');
  });

  it('adds the (status, dateTime) index used by the filtered lists', async () => {
    const indexes = await db.prisma.$queryRawUnsafe<{ name: string }[]>(`PRAGMA index_list('Event')`);
    expect(indexes.map((index) => index.name)).toContain('Event_status_dateTime_idx');
  });

  it('IdempotencyKey: one row per (user, key), and it must point at a real booking', async () => {
    const data = { userId: 'u1', key: 'k1', requestHash: 'h', bookingId: 'b1', expiresAt: new Date(ms) };
    await db.prisma.idempotencyKey.create({ data });
    await expect(db.prisma.idempotencyKey.create({ data })).rejects.toMatchObject({ code: 'P2002' });
    await expect(
      db.prisma.idempotencyKey.create({ data: { ...data, key: 'k2', bookingId: 'no-such-booking' } }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });
});
