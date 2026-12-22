import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaBookingRepository } from '../../src/repositories/bookingRepository';
import { PrismaEventRepository } from '../../src/repositories/eventRepository';
import { applyMigrationFiles, createTestDb, migrationFiles, type TestDb } from '../phase1/helpers/testDb';

const PHASE4_MIGRATION = '_phase4_organizers_audit_versioning';
const ms = Date.parse('2030-01-15T18:30:00.000Z');
const updatedMs = Date.parse('2026-12-01T10:00:00.000Z');
let db: TestDb;

beforeAll(async () => {
  const files = migrationFiles();
  const phase4 = files.findIndex((file) => file.includes(PHASE4_MIGRATION));
  expect(phase4).toBeGreaterThan(0);

  // Database as it is after Phase 2, with real-looking data in it.
  db = await createTestDb({ migrations: files.slice(0, phase4) });
  const sql = (statement: string) => db.prisma.$executeRawUnsafe(statement);
  await sql(`INSERT INTO "User" (id, name, email, passwordHash, role, createdAt) VALUES ('u1', 'U', 'u@x.com', 'h', 'USER', ${ms})`);
  await sql(`INSERT INTO "User" (id, name, email, passwordHash, role, createdAt) VALUES ('a1', 'A', 'a@x.com', 'h', 'ADMIN', ${ms})`);
  for (const [id, code, seats, total, status] of [
    ['eA', 'JAZZ-01', 7, 10, 'PUBLISHED'],
    ['eB', 'ROCK-01', 50, 50, 'DRAFT'],
  ] as const) {
    await sql(`INSERT INTO "Event" (id, code, name, venue, category, dateTime, ticketPrice, seatsAvailable, totalSeats, currency, description, imageUrl, status, createdAt, updatedAt)
               VALUES ('${id}', '${code}', '${code}', 'Hall', 'concert', ${ms}, 50000, ${seats}, ${total}, 'INR', 'About ${code}', NULL, '${status}', ${updatedMs}, ${updatedMs})`);
  }
  await sql(`INSERT INTO "Booking" (id, userId, eventId, tickets, totalPrice, bookedAt, status, cancelledAt)
             VALUES ('b1', 'u1', 'eA', 3, 150000, ${updatedMs}, 'CONFIRMED', NULL)`);

  await applyMigrationFiles(db.prisma, files.slice(phase4)); // Phase 4 and anything after it
});
afterAll(async () => db.cleanup());

describe('Phase 4 migration on existing data', () => {
  it('existing events get no owner (admins manage them) and version 1; every other column is kept', async () => {
    const rows = await db.prisma.event.findMany({ orderBy: { code: 'asc' } });
    expect(
      rows.map(({ code, ownerId, version, status, description, seatsAvailable, totalSeats }) => ({
        code, ownerId, version, status, description, seatsAvailable, totalSeats,
      })),
    ).toEqual([
      { code: 'JAZZ-01', ownerId: null, version: 1, status: 'PUBLISHED', description: 'About JAZZ-01', seatsAvailable: 7, totalSeats: 10 },
      { code: 'ROCK-01', ownerId: null, version: 1, status: 'DRAFT', description: 'About ROCK-01', seatsAvailable: 50, totalSeats: 50 },
    ]);
    expect(rows[0]?.updatedAt.getTime()).toBe(updatedMs);
  });

  it('keeps bookings attached and foreign keys valid after the table rebuild', async () => {
    expect(await db.prisma.booking.count({ where: { event: { code: 'JAZZ-01' } } })).toBe(1);
    expect(await db.prisma.$queryRawUnsafe('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('existing users keep their roles; ORGANIZER is a valid value of the same column', async () => {
    expect((await db.prisma.user.findMany({ orderBy: { id: 'asc' } })).map((user) => user.role)).toEqual(['ADMIN', 'USER']);
    await db.prisma.user.update({ where: { id: 'u1' }, data: { role: 'ORGANIZER' } });
    expect((await db.prisma.user.findUniqueOrThrow({ where: { id: 'u1' } })).role).toBe('ORGANIZER');
  });

  it('ownerId must point at a real user; deleting that user unassigns the event instead of failing', async () => {
    await expect(db.prisma.event.update({ where: { id: 'eB' }, data: { ownerId: 'no-such-user' } })).rejects.toMatchObject({
      code: 'P2003',
    });
    await db.prisma.user.create({ data: { id: 'o1', name: 'O', email: 'o@x.com', passwordHash: 'h', role: 'ORGANIZER' } });
    await db.prisma.event.update({ where: { id: 'eB' }, data: { ownerId: 'o1' } });
    await db.prisma.user.delete({ where: { id: 'o1' } });
    expect((await db.prisma.event.findUniqueOrThrow({ where: { id: 'eB' } })).ownerId).toBeNull();
  });

  it('adds the AuditLog table (empty) and the indexes the new queries use', async () => {
    expect(await db.prisma.auditLog.count()).toBe(0);
    const names = async (table: string) =>
      (await db.prisma.$queryRawUnsafe<{ name: string }[]>(`PRAGMA index_list('${table}')`)).map((index) => index.name);
    expect(await names('Event')).toEqual(expect.arrayContaining(['Event_ownerId_dateTime_idx', 'Event_status_dateTime_idx']));
    expect(await names('AuditLog')).toEqual(
      expect.arrayContaining([
        'AuditLog_createdAt_idx',
        'AuditLog_entityType_entityId_createdAt_idx',
        'AuditLog_actorId_createdAt_idx',
        'AuditLog_eventOwnerId_createdAt_idx',
      ]),
    );
  });

  it('existing events stay visible and bookable with the new code', async () => {
    const events = new PrismaEventRepository(db.prisma);
    expect((await events.search({}, { page: 1, pageSize: 10 }, { statuses: ['PUBLISHED'] })).total).toBe(1);
    const booking = await new PrismaBookingRepository(db.prisma).bookTicketsAtomically({
      userId: 'a1',
      eventId: 'eA',
      tickets: 2,
      now: new Date(ms - 86_400_000 * 10),
    });
    expect(booking.status).toBe('CONFIRMED');
    expect((await db.prisma.event.findUniqueOrThrow({ where: { id: 'eA' } })).version).toBe(1); // bookings keep the version
  });
});
