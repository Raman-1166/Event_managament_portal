import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { AuditLogController } from '../../src/controllers/auditLogController';
import { EventController } from '../../src/controllers/eventController';
import { UserController } from '../../src/controllers/userController';
import { asyncHandler, createErrorHandler } from '../../src/middleware/errorHandler';
import type { AuditLogService } from '../../src/services/auditLogService';
import type { EventService } from '../../src/services/eventService';
import type { UserService } from '../../src/services/userService';
import type { Role } from '../../src/types/domain';

const event = {
  id: 'e-1',
  code: 'JAZZ-01',
  name: 'Jazz Night',
  venue: 'Hall',
  category: 'concert',
  dateTime: new Date('2030-01-15T18:30:00.000Z'),
  ticketPrice: 50_000,
  currency: 'INR',
  seatsAvailable: 7,
  totalSeats: 10,
  description: null,
  imageUrl: null,
  status: 'PUBLISHED',
  ownerId: 'u-1',
  version: 4,
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-01T00:00:00.000Z'),
};

const validCreate = {
  code: 'NEW-01',
  name: 'New Show',
  venue: 'Hall',
  category: 'concert',
  dateTime: '2030-02-01T18:30:00.000Z',
  ticketPrice: 10_000,
  seatsAvailable: 50,
};

function withUser(app: express.Express, role: Role, id = 'u-1') {
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id, email: `${id}@example.com`, role };
    next();
  });
}

function eventApp(role: Role = 'ORGANIZER', id = 'u-1') {
  const service = {
    listUpcomingEvents: vi.fn(async (_page: unknown, _options: unknown) => ({ items: [event], total: 1 })),
    searchEvents: vi.fn(async (_filters: unknown, _page: unknown, _options: unknown) => ({ items: [event], total: 1 })),
    getEventById: vi.fn(async (eventId: string) => ({
      ...event,
      id: eventId,
      status: eventId.startsWith('draft') ? 'DRAFT' : 'PUBLISHED',
      ownerId: eventId.endsWith('-mine') ? id : 'someone-else',
    })),
    createEvent: vi.fn(async (data: Record<string, unknown>, _ctx: unknown) => ({ ...event, ...data })),
    updateEvent: vi.fn(async (_id: string, _data: unknown, _ctx: unknown) => event),
    updateEventStatus: vi.fn(async (_id: string, status: string, _ctx: unknown) => ({ ...event, status })),
    addSeats: vi.fn(async (_id: string, _seats: number, _ctx: unknown) => event),
    deleteEvent: vi.fn(async (_id: string, _ctx: unknown) => undefined),
    changeOwner: vi.fn(async (_id: string, ownerId: string | null, _ctx: unknown) => ({ ...event, ownerId })),
  };
  const controller = new EventController(service as unknown as EventService);
  const app = express();
  withUser(app, role, id);
  app.get('/api/events', asyncHandler(controller.listUpcoming));
  app.get('/api/events/search', asyncHandler(controller.search));
  app.get('/api/events/:id', asyncHandler(controller.getById));
  app.post('/api/events', asyncHandler(controller.create));
  app.put('/api/events/:id', asyncHandler(controller.update));
  app.delete('/api/events/:id', asyncHandler(controller.remove));
  app.post('/api/events/:id/add-seats', asyncHandler(controller.addSeats));
  app.put('/api/events/:id/status', asyncHandler(controller.setStatus));
  app.put('/api/events/:id/owner', asyncHandler(controller.changeOwner));
  app.use(createErrorHandler(() => undefined));
  return { app, service };
}

const actor = (role: Role, id = 'u-1') => ({ id, email: `${id}@example.com`, role });

describe('EventController: actor and If-Match reach the service', () => {
  it('create: the caller is the actor (and becomes the owner in the service)', async () => {
    const { app, service } = eventApp('ORGANIZER');
    const res = await request(app).post('/api/events').send(validCreate);
    expect(res.status).toBe(201);
    expect(service.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'NEW-01', currency: 'INR', status: 'PUBLISHED' }),
      { actor: actor('ORGANIZER') },
    );
  });

  it('update / status / add-seats / delete / owner pass the If-Match version', async () => {
    const { app, service } = eventApp('ADMIN');
    await request(app).put('/api/events/e-1').set('If-Match', '"4"').send({ name: 'X' }).expect(200);
    expect(service.updateEvent).toHaveBeenCalledWith('e-1', { name: 'X' }, { actor: actor('ADMIN'), expectedVersion: 4 });
    await request(app).put('/api/events/e-1/status').set('If-Match', '2').send({ status: 'DRAFT' }).expect(200);
    expect(service.updateEventStatus).toHaveBeenCalledWith('e-1', 'DRAFT', { actor: actor('ADMIN'), expectedVersion: 2 });
    await request(app).post('/api/events/e-1/add-seats').send({ seats: 5 }).expect(200);
    expect(service.addSeats).toHaveBeenCalledWith('e-1', 5, { actor: actor('ADMIN') });
    await request(app).delete('/api/events/e-1').set('If-Match', '"3"').expect(204);
    expect(service.deleteEvent).toHaveBeenCalledWith('e-1', { actor: actor('ADMIN'), expectedVersion: 3 });
    await request(app).put('/api/events/e-1/owner').set('If-Match', '*').send({ ownerId: 'u-9' }).expect(200);
    expect(service.changeOwner).toHaveBeenCalledWith('e-1', 'u-9', { actor: actor('ADMIN') });
  });

  it('a malformed If-Match is a 400 before anything runs', async () => {
    const { app, service } = eventApp('ADMIN');
    const res = await request(app).put('/api/events/e-1').set('If-Match', 'W/"4"').send({ name: 'X' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(service.updateEvent).not.toHaveBeenCalled();
  });

  it('ownerId and version are refused in the event body, with a pointer to the right place', async () => {
    const { app, service } = eventApp('ADMIN');
    const owner = await request(app).put('/api/events/e-1').send({ name: 'X', ownerId: 'u-9' });
    expect(owner.status).toBe(400);
    expect(owner.body.error.message).toContain('/owner');
    const version = await request(app).put('/api/events/e-1').send({ name: 'X', version: 4 });
    expect(version.status).toBe(400);
    expect(version.body.error.message).toContain('If-Match');
    const create = await request(app).post('/api/events').send({ ...validCreate, ownerId: 'u-9' });
    expect(create.status).toBe(400);
    expect(service.updateEvent).not.toHaveBeenCalled();
    expect(service.createEvent).not.toHaveBeenCalled();
  });

  it('owner body: a user id or null; anything else -> 400', async () => {
    const { app, service } = eventApp('ADMIN');
    await request(app).put('/api/events/e-1/owner').send({ ownerId: null }).expect(200);
    expect(service.changeOwner).toHaveBeenLastCalledWith('e-1', null, { actor: actor('ADMIN') });
    for (const body of [{}, { ownerId: '' }, { ownerId: 42 }]) {
      expect((await request(app).put('/api/events/e-1/owner').send(body)).status).toBe(400);
    }
    expect(service.changeOwner).toHaveBeenCalledTimes(1);
  });

  it('name / code / venue over the limit -> 400 with the field path', async () => {
    const { app } = eventApp('ADMIN');
    for (const [field, length] of [['name', 201], ['code', 41], ['venue', 201]] as const) {
      const res = await request(app).post('/api/events').send({ ...validCreate, [field]: 'x'.repeat(length) });
      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining({ path: field })]));
      const ok = await request(app).post('/api/events').send({ ...validCreate, [field]: 'x'.repeat(length - 1) });
      expect(ok.status).toBe(201);
    }
    const update = await request(app).put('/api/events/e-1').send({ name: 'x'.repeat(201) });
    expect(update.status).toBe(400);
  });
});

describe('EventController: owner and timeframe on lists, ownership on reads', () => {
  it('owner=me for an organizer becomes their ownerId (every status)', async () => {
    const { app, service } = eventApp('ORGANIZER');
    await request(app).get('/api/events?owner=me').expect(200);
    expect(service.listUpcomingEvents).toHaveBeenLastCalledWith({ page: 1, pageSize: 20 }, { sort: 'dateTime', ownerId: 'u-1' });
    await request(app).get('/api/events/search?owner=me&status=DRAFT&when=past&sort=-dateTime').expect(200);
    expect(service.searchEvents).toHaveBeenLastCalledWith(
      {},
      { page: 1, pageSize: 20 },
      { sort: '-dateTime', statuses: ['DRAFT'], ownerId: 'u-1', when: 'past' },
    );
  });

  it('a USER filtering by owner -> 403; an unknown timeframe -> 400', async () => {
    const asUser = eventApp('USER');
    expect((await request(asUser.app).get('/api/events/search?owner=me')).status).toBe(403);
    const res = await request(asUser.app).get('/api/events/search?when=yesterday');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('upcoming');
    expect(asUser.service.searchEvents).not.toHaveBeenCalled();
  });

  it('when is a search parameter: GET /api/events stays upcoming-only and ignores it', async () => {
    const { app, service } = eventApp('ADMIN');
    await request(app).get('/api/events?when=past').expect(200);
    expect(service.listUpcomingEvents).toHaveBeenLastCalledWith({ page: 1, pageSize: 20 }, { sort: 'dateTime' });
  });

  it('pagination links keep owner and when', async () => {
    const { app, service } = eventApp('ORGANIZER');
    service.searchEvents.mockResolvedValueOnce({ items: [event], total: 3 });
    const res = await request(app).get('/api/events/search?owner=me&when=upcoming&pageSize=1');
    for (const link of String(res.headers.link).split(', ')) {
      expect(link).toContain('owner=me');
      expect(link).toContain('when=upcoming');
    }
  });

  it("an organizer opens their own draft; someone else's draft is a 404", async () => {
    const { app } = eventApp('ORGANIZER');
    expect((await request(app).get('/api/events/draft-mine')).status).toBe(200);
    expect((await request(app).get('/api/events/draft-theirs')).status).toBe(404);
    expect((await request(app).get('/api/events/published-theirs')).status).toBe(200);
  });

  it('event JSON carries ownerId and version', async () => {
    const { app } = eventApp('USER');
    const res = await request(app).get('/api/events/published-theirs');
    expect(res.body).toMatchObject({ ownerId: 'someone-else', version: 4 });
  });
});

describe('UserController', () => {
  function userApp(role: Role = 'ADMIN') {
    const summary = { id: 'u-2', name: 'Bob', email: 'bob@example.com', role: 'ORGANIZER', createdAt: new Date() };
    const service = {
      listUsers: vi.fn(async (_filters: unknown, _page: unknown) => ({ items: [summary], total: 41 })),
      changeRole: vi.fn(async (_id: string, role: string, _actor: unknown) => ({ ...summary, role })),
    };
    const controller = new UserController(service as unknown as UserService);
    const app = express();
    withUser(app, role, 'a-1');
    app.get('/api/users', asyncHandler(controller.list));
    app.put('/api/users/:id/role', asyncHandler(controller.changeRole));
    app.use(createErrorHandler(() => undefined));
    return { app, service };
  }

  it('lists with role/q filters and pagination headers', async () => {
    const { app, service } = userApp();
    const res = await request(app).get('/api/users?role=ORGANIZER&q=bo&page=2');
    expect(res.status).toBe(200);
    expect(service.listUsers).toHaveBeenCalledWith({ role: 'ORGANIZER', q: 'bo' }, { page: 2, pageSize: 20 });
    expect(res.headers['x-total-count']).toBe('41');
    expect(res.body[0]).toMatchObject({ email: 'bob@example.com' });
  });

  it('an unknown role filter -> 400', async () => {
    const { app, service } = userApp();
    expect((await request(app).get('/api/users?role=OWNER')).status).toBe(400);
    expect(service.listUsers).not.toHaveBeenCalled();
  });

  it('changes a role with the caller as actor; the role must be USER | ORGANIZER | ADMIN', async () => {
    const { app, service } = userApp();
    const res = await request(app).put('/api/users/u-2/role').send({ role: 'ORGANIZER' });
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('ORGANIZER');
    expect(service.changeRole).toHaveBeenCalledWith('u-2', 'ORGANIZER', actor('ADMIN', 'a-1'));
    for (const body of [{}, { role: 'SUPERUSER' }, { role: 'admin' }]) {
      expect((await request(app).put('/api/users/u-2/role').send(body)).status).toBe(400);
    }
    expect(service.changeRole).toHaveBeenCalledTimes(1);
  });
});

describe('AuditLogController', () => {
  function auditApp(role: Role = 'ADMIN') {
    const service = { list: vi.fn(async (_filters: unknown, _page: unknown, _viewer: unknown) => ({ items: [], total: 0 })) };
    const controller = new AuditLogController(service as unknown as AuditLogService);
    const app = express();
    withUser(app, role, 'o-1');
    app.get('/api/audit-logs', asyncHandler(controller.list));
    app.use(createErrorHandler(() => undefined));
    return { app, service };
  }

  it('passes validated filters, the page and the viewer', async () => {
    const { app, service } = auditApp('ORGANIZER');
    const res = await request(app).get(
      '/api/audit-logs?action=EVENT_UPDATED&entityType=EVENT&entityId=e-1&actorId=a-1&from=2030-01-01T00:00:00.000Z&pageSize=50',
    );
    expect(res.status).toBe(200);
    expect(res.headers['x-total-count']).toBe('0');
    expect(service.list).toHaveBeenCalledWith(
      { action: 'EVENT_UPDATED', entityType: 'EVENT', entityId: 'e-1', actorId: 'a-1', from: new Date('2030-01-01T00:00:00.000Z') },
      { page: 1, pageSize: 50 },
      actor('ORGANIZER', 'o-1'),
    );
  });

  it('unknown action / entity type, bad dates or from > to -> 400', async () => {
    const { app, service } = auditApp();
    for (const query of ['action=EVENT_VIEWED', 'entityType=BOOKING', 'from=yesterday', 'from=2030-01-02&to=2030-01-01']) {
      expect((await request(app).get(`/api/audit-logs?${query}`)).status, query).toBe(400);
    }
    expect(service.list).not.toHaveBeenCalled();
  });
});
