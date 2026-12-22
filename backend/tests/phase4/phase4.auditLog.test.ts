import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ForbiddenError } from '../../src/errors/AppError';
import { PrismaAuditLogRepository } from '../../src/repositories/auditLogRepository';
import { PrismaEventRepository } from '../../src/repositories/eventRepository';
import { PrismaUserRepository } from '../../src/repositories/userRepository';
import { AuditLogService } from '../../src/services/auditLogService';
import { createTestDb, type TestDb } from '../phase1/helpers/testDb';
import { actorOf, auditContext, eventData, makeUser, type UserRow } from './helpers/fixtures';

let db: TestDb;
let prisma: PrismaClient;
let service: AuditLogService;
let admin: UserRow;
let org1: UserRow;
let org2: UserRow;
let customer: UserRow;
/** label -> audit entry id (autoincrement = insertion order), in the order the actions happened. */
const ids: Record<string, number> = {};
const ALL = { page: 1, pageSize: 100 };

async function lastEntryId(): Promise<number> {
  const entry = await prisma.auditLog.findFirstOrThrow({ orderBy: { id: 'desc' } });
  return entry.id;
}

beforeAll(async () => {
  db = await createTestDb();
  prisma = db.prisma;
  service = new AuditLogService(new PrismaAuditLogRepository(prisma));
  const events = new PrismaEventRepository(prisma);
  const users = new PrismaUserRepository(prisma);
  admin = await makeUser(prisma, 'ADMIN');
  org1 = await makeUser(prisma, 'ORGANIZER');
  org2 = await makeUser(prisma, 'ORGANIZER');
  customer = await makeUser(prisma, 'USER');

  const step = async (label: string, action: () => Promise<unknown>) => {
    await action();
    ids[label] = await lastEntryId();
  };
  // A small history with every visibility case in it (timestamps strictly increase).
  const e1 = await events.create(eventData({ ownerId: org1.id }), { audit: auditContext(org1) });
  ids.e1Created = await lastEntryId();
  await step('e1EditedByAdmin', () => events.update(e1.id, { name: 'Edited by admin' }, { audit: auditContext(admin) }));
  await events.create(eventData({ ownerId: org2.id }), { audit: auditContext(org2) });
  ids.e2Created = await lastEntryId();
  await step('roleChange', () => users.changeRole(customer.id, 'ORGANIZER', { audit: auditContext(admin) }));
  const e3 = await events.create(eventData({ ownerId: org1.id }), { audit: auditContext(org1) });
  ids.e3Created = await lastEntryId();
  await step('e3DeletedByAdmin', () => events.delete(e3.id, { audit: auditContext(admin) }));
  const e4 = await events.create(eventData({ ownerId: org2.id }), { audit: auditContext(org2) });
  ids.e4Created = await lastEntryId();
  await step('e4ToOrg1', () => events.changeOwner(e4.id, org1.id, { audit: auditContext(admin) }));
  await step('e4EditedByOrg1', () => events.update(e4.id, { name: 'Now mine' }, { audit: auditContext(org1) }));
  const e5 = await events.create(eventData({ ownerId: org1.id }), { audit: auditContext(org1) });
  ids.e5Created = await lastEntryId();
  await step('e5ToOrg2', () => events.changeOwner(e5.id, org2.id, { audit: auditContext(admin) }));
  await step('e5EditedByOrg2', () => events.update(e5.id, { name: 'Now theirs' }, { audit: auditContext(org2) }));
});
afterAll(async () => db.cleanup());

const labelsOf = (entries: { id: number }[]) => {
  const byId = Object.fromEntries(Object.entries(ids).map(([label, id]) => [id, label]));
  return entries.map((entry) => byId[entry.id] ?? entry.id);
};

describe('who sees what', () => {
  it('ADMIN: every entry, newest first, with actor and before/after', async () => {
    const page = await service.list({}, ALL, actorOf(admin));
    expect(page.total).toBe(12);
    expect(labelsOf(page.items)).toEqual([
      'e5EditedByOrg2',
      'e5ToOrg2',
      'e5Created',
      'e4EditedByOrg1',
      'e4ToOrg1',
      'e4Created',
      'e3DeletedByAdmin',
      'e3Created',
      'roleChange',
      'e2Created',
      'e1EditedByAdmin',
      'e1Created',
    ]);
    expect(page.items[0]).toMatchObject({
      action: 'EVENT_UPDATED',
      entityType: 'EVENT',
      actor: { id: org2.id, email: org2.email, role: 'ORGANIZER' },
      before: { name: expect.any(String) },
      after: { name: 'Now theirs' },
    });
    expect(page.items[0]?.createdAt).toBeInstanceOf(Date);
  });

  it('ORGANIZER: the full history of the events they own now + entries from while an event was theirs', async () => {
    const page = await service.list({}, ALL, actorOf(org1));
    expect(labelsOf(page.items)).toEqual([
      'e5ToOrg2', // e5 was theirs when it was handed over
      'e5Created',
      'e4EditedByOrg1',
      'e4ToOrg1', // e4 is theirs now: its whole history, incl. what org2 did before
      'e4Created',
      'e3DeletedByAdmin', // the event is gone, but it was theirs: they can see why
      'e3Created',
      'e1EditedByAdmin',
      'e1Created',
    ]);
    expect(page.total).toBe(9);
  });

  it("ORGANIZER: never other organizers' events, never role changes", async () => {
    const page = await service.list({}, ALL, actorOf(org2));
    expect(labelsOf(page.items)).toEqual([
      'e5EditedByOrg2',
      'e5ToOrg2',
      'e5Created',
      'e4ToOrg1',
      'e4Created',
      'e2Created',
    ]);
    expect(labelsOf(page.items)).not.toContain('e4EditedByOrg1'); // e4 is not theirs any more
  });

  it('USER: 403', async () => {
    await expect(service.list({}, ALL, actorOf(customer))).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('filters and pages', () => {
  it('by action, entity, actor; organizer scope still applies on top', async () => {
    expect(labelsOf((await service.list({ action: 'EVENT_OWNER_CHANGED' }, ALL, actorOf(admin))).items)).toEqual([
      'e5ToOrg2',
      'e4ToOrg1',
    ]);
    expect(labelsOf((await service.list({ entityType: 'USER' }, ALL, actorOf(admin))).items)).toEqual(['roleChange']);
    expect((await service.list({ entityType: 'USER' }, ALL, actorOf(org1))).total).toBe(0);
    const e1 = (await prisma.auditLog.findUniqueOrThrow({ where: { id: ids.e1Created } })).entityId;
    expect(labelsOf((await service.list({ entityType: 'EVENT', entityId: e1 }, ALL, actorOf(org1))).items)).toEqual([
      'e1EditedByAdmin',
      'e1Created',
    ]);
    expect((await service.list({ entityId: e1 }, ALL, actorOf(org2))).total).toBe(0);
    expect(labelsOf((await service.list({ actorId: org1.id }, ALL, actorOf(admin))).items)).toEqual([
      'e5Created',
      'e4EditedByOrg1',
      'e3Created',
      'e1Created',
    ]);
  });

  it('from / to are inclusive bounds on the timestamp', async () => {
    const at = async (label: string) => (await prisma.auditLog.findUniqueOrThrow({ where: { id: ids[label] } })).createdAt;
    const from = await at('roleChange');
    const to = await at('e4Created');
    expect(labelsOf((await service.list({ from, to }, ALL, actorOf(admin))).items)).toEqual([
      'e4Created',
      'e3DeletedByAdmin',
      'e3Created',
      'roleChange',
    ]);
  });

  it('pages with a stable order and the full total', async () => {
    const first = await service.list({}, { page: 1, pageSize: 5 }, actorOf(admin));
    const third = await service.list({}, { page: 3, pageSize: 5 }, actorOf(admin));
    expect(first.total).toBe(12);
    expect(labelsOf(first.items)).toEqual(['e5EditedByOrg2', 'e5ToOrg2', 'e5Created', 'e4EditedByOrg1', 'e4ToOrg1']);
    expect(labelsOf(third.items)).toEqual(['e1EditedByAdmin', 'e1Created']);
  });
});
