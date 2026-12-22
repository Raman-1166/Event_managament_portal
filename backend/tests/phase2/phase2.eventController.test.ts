import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { EventController } from '../../src/controllers/eventController';
import { asyncHandler, createErrorHandler } from '../../src/middleware/errorHandler';
import type { EventService } from '../../src/services/eventService';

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

/** [PHASE 4] What the controller passes to the service as the actor (= req.user below). */
const callerAs = (role: 'USER' | 'ADMIN') => ({ id: 'u-1', email: 'someone@example.com', role });

function setup(role: 'USER' | 'ADMIN' = 'USER') {
  const service = {
    listUpcomingEvents: vi.fn(async (_page: unknown, _options: unknown) => ({ items: [event], total: 3 })),
    searchEvents: vi.fn(async (_filters: unknown, _page: unknown, _options: unknown) => ({ items: [event], total: 1 })),
    getEventById: vi.fn(async (id: string) => ({ ...event, id, status: id === 'draft-1' ? 'DRAFT' : 'PUBLISHED' })),
    createEvent: vi.fn(async (data: Record<string, unknown>) => ({ ...event, ...data })),
    updateEvent: vi.fn(async (_id: string, _data: unknown) => event),
    updateEventStatus: vi.fn(async (_id: string, status: string) => ({ ...event, status })),
  };
  const controller = new EventController(service as unknown as EventService);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u-1', email: 'someone@example.com', role };
    next();
  });
  app.get('/api/events', asyncHandler(controller.listUpcoming));
  app.get('/api/events/search', asyncHandler(controller.search));
  app.get('/api/events/:id', asyncHandler(controller.getById));
  app.post('/api/events', asyncHandler(controller.create));
  app.put('/api/events/:id', asyncHandler(controller.update));
  app.put('/api/events/:id/status', asyncHandler(controller.setStatus));
  app.use(createErrorHandler(() => undefined));
  return { app, service };
}

describe('list + search: sort and status visibility', () => {
  it('a USER gets PUBLISHED events, sorted by dateTime by default', async () => {
    const { app, service } = setup('USER');
    expect((await request(app).get('/api/events')).status).toBe(200);
    expect(service.listUpcomingEvents).toHaveBeenCalledWith(
      { page: 1, pageSize: 20 },
      { sort: 'dateTime', statuses: ['PUBLISHED'] },
    );
  });

  it('an ADMIN gets every status by default, or exactly the one they filter by', async () => {
    const { app, service } = setup('ADMIN');
    await request(app).get('/api/events');
    expect(service.listUpcomingEvents).toHaveBeenLastCalledWith(
      { page: 1, pageSize: 20 },
      { sort: 'dateTime', statuses: undefined },
    );
    await request(app).get('/api/events?status=DRAFT&sort=-createdAt');
    expect(service.listUpcomingEvents).toHaveBeenLastCalledWith(
      { page: 1, pageSize: 20 },
      { sort: '-createdAt', statuses: ['DRAFT'] },
    );
  });

  it('a USER asking for drafts -> 403 and the service is not called', async () => {
    const { app, service } = setup('USER');
    const res = await request(app).get('/api/events?status=DRAFT');
    expect(res.status).toBe(403);
    expect(service.listUpcomingEvents).not.toHaveBeenCalled();
  });

  it('an unknown sort -> 400 listing the allowed values', async () => {
    const { app, service } = setup();
    const res = await request(app).get('/api/events?sort=popularity');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(res.body)).toContain('-ticketPrice');
    expect(service.listUpcomingEvents).not.toHaveBeenCalled();
  });

  it('pagination links keep the sort parameter', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/events?sort=-ticketPrice&pageSize=1');
    expect(res.headers.link).toContain('rel="next"');
    for (const link of String(res.headers.link).split(', ')) {
      expect(link).toContain('sort=-ticketPrice');
    }
  });

  it('search: sort/status never reach the filter schema; filters still work', async () => {
    const { app, service } = setup('ADMIN');
    const res = await request(app).get('/api/events/search?name=jazz&sort=name&status=COMPLETED&page=2');
    expect(res.status).toBe(200);
    const [filters, page, options] = service.searchEvents.mock.calls[0] ?? [];
    expect(filters).toEqual({ name: 'jazz' });
    expect(page).toEqual({ page: 2, pageSize: 20 });
    expect(options).toEqual({ sort: 'name', statuses: ['COMPLETED'] });
  });
});

describe('GET /api/events/:id visibility', () => {
  it('a USER cannot open a draft (404, same as a missing event)', async () => {
    const res = await request(setup('USER').app).get('/api/events/draft-1');
    expect(res.status).toBe(404);
    expect(res.body.error).toEqual({ code: 'NOT_FOUND', message: 'Event not found' });
  });

  it('an ADMIN can open a draft', async () => {
    const res = await request(setup('ADMIN').app).get('/api/events/draft-1');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('DRAFT');
  });
});

describe('create / update with the new fields', () => {
  it('create: description, imageUrl and DRAFT reach the service', async () => {
    const { app, service } = setup('ADMIN');
    const res = await request(app)
      .post('/api/events')
      .send({ ...validCreate, status: 'DRAFT', description: ' Jazz. ', imageUrl: 'https://cdn.example.com/j.jpg' });
    expect(res.status).toBe(201);
    expect(service.createEvent.mock.calls[0]?.[0]).toMatchObject({
      status: 'DRAFT',
      description: 'Jazz.',
      imageUrl: 'https://cdn.example.com/j.jpg',
    });
  });

  it('create: status defaults to PUBLISHED; COMPLETED or an http image -> 400', async () => {
    const { app, service } = setup('ADMIN');
    await request(app).post('/api/events').send(validCreate);
    expect(service.createEvent.mock.calls[0]?.[0]).toMatchObject({ status: 'PUBLISHED' });
    expect((await request(app).post('/api/events').send({ ...validCreate, status: 'COMPLETED' })).status).toBe(400);
    expect((await request(app).post('/api/events').send({ ...validCreate, imageUrl: 'http://x.example/a.jpg' })).status).toBe(400);
  });

  it('PUT with status -> 400 pointing at PUT /status; the service is not called', async () => {
    const { app, service } = setup('ADMIN');
    const res = await request(app).put('/api/events/e-1').send({ name: 'X', status: 'PUBLISHED' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('/api/events/{id}/status');
    expect(service.updateEvent).not.toHaveBeenCalled();
  });

  it('PUT: description null clears it', async () => {
    const { app, service } = setup('ADMIN');
    expect((await request(app).put('/api/events/e-1').send({ description: null })).status).toBe(200);
    expect(service.updateEvent).toHaveBeenCalledWith('e-1', { description: null }, { actor: callerAs('ADMIN') }); // [PHASE 4] + ctx
  });
});

describe('PUT /api/events/:id/status', () => {
  it('passes the new status to the service', async () => {
    const { app, service } = setup('ADMIN');
    const res = await request(app).put('/api/events/e-1/status').send({ status: 'PUBLISHED' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('PUBLISHED');
    expect(service.updateEventStatus).toHaveBeenCalledWith('e-1', 'PUBLISHED', { actor: callerAs('ADMIN') }); // [PHASE 4] + ctx
  });

  it('an unknown status -> 400', async () => {
    const { app, service } = setup('ADMIN');
    expect((await request(app).put('/api/events/e-1/status').send({ status: 'ARCHIVED' })).status).toBe(400);
    expect(service.updateEventStatus).not.toHaveBeenCalled();
  });
});
