import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaEventRepository } from '../../src/repositories/eventRepository';
import { applyMigrationFiles, createTestDb, migrationFiles, type TestDb } from './helpers/testDb';

const PHASE1_MIGRATION = '_phase1_capacity_currency_logout';
const ms = Date.parse('2030-01-15T18:30:00.000Z');
let db: TestDb;

beforeAll(async () => {
  const files = migrationFiles();
  const phase1 = files.findIndex((file) => file.includes(PHASE1_MIGRATION));
  expect(phase1).toBeGreaterThan(0);

  // Database as it is today: every migration BEFORE Phase 1, with real-looking data in it.
  db = await createTestDb({ migrations: files.slice(0, phase1) });
  const sql = (statement: string) => db.prisma.$executeRawUnsafe(statement);
  await sql(`INSERT INTO "User" (id, name, email, passwordHash, role, createdAt) VALUES ('u1', 'U', 'u@x.com', 'h', 'USER', ${ms})`);
  for (const [id, code, seats] of [['eA', 'JAZZ-01', 7], ['eB', 'ROCK-01', 50], ['eC', 'SOLD-01', 0]] as const) {
    await sql(`INSERT INTO "Event" (id, code, name, venue, category, dateTime, ticketPrice, seatsAvailable, createdAt, updatedAt)
               VALUES ('${id}', '${code}', '${code}', 'Hall', 'concert', ${ms}, 50000, ${seats}, ${ms}, ${ms})`);
  }
  for (const [id, eventId, tickets, status] of [
    ['b1', 'eA', 2, 'CONFIRMED'],
    ['b2', 'eA', 1, 'CONFIRMED'],
    ['b3', 'eA', 4, 'CANCELLED'],
    ['b4', 'eC', 5, 'CONFIRMED'],
  ] as const) {
    await sql(`INSERT INTO "Booking" (id, userId, eventId, tickets, totalPrice, bookedAt, status, cancelledAt)
               VALUES ('${id}', 'u1', '${eventId}', ${tickets}, ${tickets * 50000}, ${ms}, '${status}', ${status === 'CANCELLED' ? ms : 'NULL'})`);
  }

  // Phase 1 AND every later migration: the generated client always matches the LATEST schema, so stopping
  // after Phase 1 breaks as soon as a later migration adds columns (e.g. Phase 2's Event.description).
  await applyMigrationFiles(db.prisma, files.slice(phase1));
});
afterAll(async () => db.cleanup());

describe('Phase 1 migration on existing data', () => {
  it('backfills totalSeats = available + CONFIRMED tickets (cancelled ones do not count)', async () => {
    const rows = await db.prisma.event.findMany({ orderBy: { code: 'asc' } });
    expect(rows.map(({ code, seatsAvailable, totalSeats, currency }) => ({ code, seatsAvailable, totalSeats, currency }))).toEqual([
      { code: 'JAZZ-01', seatsAvailable: 7, totalSeats: 10, currency: 'INR' },
      { code: 'ROCK-01', seatsAvailable: 50, totalSeats: 50, currency: 'INR' },
      { code: 'SOLD-01', seatsAvailable: 0, totalSeats: 5, currency: 'INR' },
    ]);
  });

  it('keeps bookings attached and foreign keys valid after the table rebuild', async () => {
    expect(await db.prisma.booking.count({ where: { event: { code: 'JAZZ-01' } } })).toBe(3);
    expect(await db.prisma.$queryRawUnsafe('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('existing events keep working with the new repository code', async () => {
    const repo = new PrismaEventRepository(db.prisma);
    expect(await repo.addSeats('eC', 5)).toMatchObject({ seatsAvailable: 5, totalSeats: 10 });
    expect(await repo.update('eA', { totalSeats: 12 })).toMatchObject({ seatsAvailable: 9, totalSeats: 12 });
  });

  it('creates the RevokedToken table for logout', async () => {
    await db.prisma.revokedToken.create({ data: { tokenHash: 'h', userId: 'u1', expiresAt: new Date(ms) } });
    expect(await db.prisma.revokedToken.count()).toBe(1);
  });
});
