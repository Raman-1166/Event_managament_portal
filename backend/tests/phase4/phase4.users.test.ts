import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ForbiddenError, NotFoundError } from '../../src/errors/AppError';
import { PrismaEventRepository } from '../../src/repositories/eventRepository';
import { PrismaUserRepository } from '../../src/repositories/userRepository';
import { UserService } from '../../src/services/userService';
import { createTestDb, type TestDb } from '../phase1/helpers/testDb';
import { NOW, actorOf, auditContext, clock, eventData, makeUser, type UserRow } from './helpers/fixtures';

const roleOf = async (prisma: PrismaClient, id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).role;
const auditOf = (prisma: PrismaClient, entityId: string) =>
  prisma.auditLog.findMany({ where: { entityId }, orderBy: { createdAt: 'asc' } });

describe('listing users (admin screen)', () => {
  let db: TestDb;
  let service: UserService;

  beforeAll(async () => {
    db = await createTestDb();
    service = new UserService(new PrismaUserRepository(db.prisma), clock);
    for (const [name, email, role] of [
      ['Zoya Admin', 'zoya@example.com', 'ADMIN'],
      ['Bob Organizer', 'bob@example.com', 'ORGANIZER'],
      ['Asha', 'asha@example.com', 'USER'],
      ['Carl Bobson', 'carl@example.com', 'USER'],
    ] as const) {
      await db.prisma.user.create({ data: { name, email, role, passwordHash: '$2b$10$secret-hash' } });
    }
  });
  afterAll(async () => db.cleanup());

  it('never exposes the password hash; sorted by email; total for the pagination headers', async () => {
    const { items, total } = await service.listUsers({}, { page: 1, pageSize: 20 });
    expect(total).toBe(4);
    expect(items.map((user) => user.email)).toEqual(['asha@example.com', 'bob@example.com', 'carl@example.com', 'zoya@example.com']);
    for (const user of items) {
      expect(Object.keys(user).sort()).toEqual(['createdAt', 'email', 'id', 'name', 'role']);
    }
    expect(JSON.stringify(items)).not.toContain('secret-hash');
  });

  it('filters by role and by a search term on name or email; pages', async () => {
    expect((await service.listUsers({ role: 'ORGANIZER' }, { page: 1, pageSize: 20 })).items.map((u) => u.email)).toEqual([
      'bob@example.com',
    ]);
    expect((await service.listUsers({ q: 'bob' }, { page: 1, pageSize: 20 })).items.map((u) => u.email)).toEqual([
      'bob@example.com',
      'carl@example.com',
    ]);
    const second = await service.listUsers({}, { page: 2, pageSize: 3 });
    expect(second).toMatchObject({ total: 4 });
    expect(second.items.map((u) => u.email)).toEqual(['zoya@example.com']);
  });
});

describe('changing roles', () => {
  let db: TestDb;
  let prisma: PrismaClient;
  let users: PrismaUserRepository;
  let service: UserService;
  let admin: UserRow;

  beforeAll(async () => {
    db = await createTestDb();
    prisma = db.prisma;
    users = new PrismaUserRepository(prisma);
    service = new UserService(users, clock);
    admin = await makeUser(prisma, 'ADMIN');
  });
  afterAll(async () => db.cleanup());

  it('the last admin cannot be demoted (409 LAST_ADMIN), even through the repository', async () => {
    const someone = await makeUser(prisma, 'USER');
    await expect(users.changeRole(admin.id, 'USER', { audit: auditContext(someone) })).rejects.toMatchObject({
      statusCode: 409,
      code: 'LAST_ADMIN',
    });
    expect(await roleOf(prisma, admin.id)).toBe('ADMIN');
  });

  it('USER -> ORGANIZER: returns the safe summary and logs USER_ROLE_CHANGED (who, when, before -> after)', async () => {
    const target = await makeUser(prisma, 'USER');
    const updated = await service.changeRole(target.id, 'ORGANIZER', actorOf(admin));
    expect(updated).toMatchObject({ id: target.id, email: target.email, role: 'ORGANIZER' });
    expect(updated).not.toHaveProperty('passwordHash');
    const [entry] = await auditOf(prisma, target.id);
    expect(entry).toMatchObject({
      action: 'USER_ROLE_CHANGED',
      entityType: 'USER',
      entityLabel: target.email,
      eventOwnerId: null,
      actorId: admin.id,
      actorRole: 'ADMIN',
      before: { role: 'USER' },
      after: { role: 'ORGANIZER' },
    });
    expect(entry?.createdAt.toISOString()).toBe(NOW.toISOString());
  });

  it('the same role again is a no-op (nothing logged)', async () => {
    const target = await makeUser(prisma, 'ORGANIZER');
    await service.changeRole(target.id, 'ORGANIZER', actorOf(admin));
    expect(await auditOf(prisma, target.id)).toHaveLength(0);
  });

  it('nobody changes their own role (403 CANNOT_CHANGE_OWN_ROLE); unknown user -> 404', async () => {
    const error = await service.changeRole(admin.id, 'USER', actorOf(admin)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenError);
    expect(error).toMatchObject({ code: 'CANNOT_CHANGE_OWN_ROLE' });
    await expect(service.changeRole('no-such-user', 'ORGANIZER', actorOf(admin))).rejects.toBeInstanceOf(NotFoundError);
  });

  it('an owner of events cannot become a USER until the events are reassigned (409 USER_OWNS_EVENTS)', async () => {
    const organizer = await makeUser(prisma, 'ORGANIZER');
    const events = new PrismaEventRepository(prisma);
    const owned = await events.create(eventData({ ownerId: organizer.id }));
    await expect(service.changeRole(organizer.id, 'USER', actorOf(admin))).rejects.toMatchObject({
      statusCode: 409,
      code: 'USER_OWNS_EVENTS',
      message: 'Reassign the 1 event this user owns before making them a USER',
    });
    expect(await roleOf(prisma, organizer.id)).toBe('ORGANIZER');
    expect(await auditOf(prisma, organizer.id)).toHaveLength(0);

    await events.changeOwner(owned.id, admin.id);
    expect((await service.changeRole(organizer.id, 'USER', actorOf(admin))).role).toBe('USER');
  });

  it('an admin can make another admin, and then demote them (the actor stays admin)', async () => {
    const target = await makeUser(prisma, 'ORGANIZER');
    expect((await service.changeRole(target.id, 'ADMIN', actorOf(admin))).role).toBe('ADMIN');
    expect((await service.changeRole(target.id, 'ORGANIZER', actorOf(admin))).role).toBe('ORGANIZER');
    expect((await auditOf(prisma, target.id)).map((entry) => entry.after)).toEqual([{ role: 'ADMIN' }, { role: 'ORGANIZER' }]);
  });
});
