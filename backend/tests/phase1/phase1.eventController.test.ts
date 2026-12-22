import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { EventController } from '../../src/controllers/eventController';
import { NotFoundError } from '../../src/errors/AppError';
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
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-01T00:00:00.000Z'),
};

const ADMIN = { id: 'a-1', email: 'admin@example.com', role: 'ADMIN' as const };

function setup() {
  const service = {
    listUpcomingEvents: vi.fn(async (_page: unknown, _options?: unknown) => ({ items: [event], total: 41 })),
    searchEvents: vi.fn(async (_filters: unknown, _page: unknown, _options?: unknown) => ({ items: [event], total: 1 })),
    getEventById: vi.fn(async (id: string) => {
      if (id !== 'e-1') throw new NotFoundError('Event not found');
      return event;
    }),
    updateEvent: vi.fn(async (_id: string, _data: unknown) => event),
  };
  const controller = new EventController(service as unknown as EventService);
  const app = express();
  app.use(express.json());
  // [PHASE 4] management handlers need the caller (ownership + audit trail); authenticate always sets it.
  app.use((req, _res, next) => {
    req.user = ADMIN;
    next();
  });
  app.get('/api/events', asyncHandler(controller.listUpcoming));
  app.get('/api/events/search', asyncHandler(controller.search));
  app.get('/api/events/:id', asyncHandler(controller.getById));
  app.put('/api/events/:id', asyncHandler(controller.update));
  app.use(createErrorHandler(() => undefined));
  return { app, service };
}

describe('GET /api/events/:id', () => {
  it('returns the event with capacity and currency', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/events/e-1');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: 'e-1', totalSeats: 10, seatsAvailable: 7, currency: 'INR' });
  });

  it('unknown id -> 404', async () => {
    const res = await request(setup().app).get('/api/events/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('pagination on list and search', () => {
  it('list: default page goes to the service, body stays an array, totals in headers', async () => {
    const { app, service } = setup();
    const res = await request(app).get('/api/events');
    // Phase 2 added a 2nd argument (sort/status options, covered in phase2.eventController.test.ts).
    expect(service.listUpcomingEvents).toHaveBeenCalledWith({ page: 1, pageSize: 20 }, expect.anything());
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.headers['x-total-count']).toBe('41');
    expect(res.headers['x-total-pages']).toBe('3');
  });

  it('search: filters and page are separated', async () => {
    const { app, service } = setup();
    const res = await request(app).get('/api/events/search?category=concert&page=2&pageSize=5');
    expect(res.status).toBe(200);
    expect(service.searchEvents).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'concert' }),
      { page: 2, pageSize: 5 },
      expect.anything(), // Phase 2: sort/status options
    );
    const filters = service.searchEvents.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
    expect(filters).not.toHaveProperty('page');
    expect(filters).not.toHaveProperty('pageSize');
  });

  it('pageSize above 100 -> 400 with details, service untouched', async () => {
    const { app, service } = setup();
    const res = await request(app).get('/api/events?pageSize=500');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(service.listUpcomingEvents).not.toHaveBeenCalled();
  });
});

describe('PUT /api/events/:id — capacity rules', () => {
  it('seatsAvailable in the body -> 400 with a hint, nothing updated (audit F-08)', async () => {
    const { app, service } = setup();
    const res = await request(app).put('/api/events/e-1').send({ name: 'New', seatsAvailable: 13 });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('totalSeats');
    expect(service.updateEvent).not.toHaveBeenCalled();
  });

  it('totalSeats is accepted and passed to the service', async () => {
    const { app, service } = setup();
    const res = await request(app).put('/api/events/e-1').send({ totalSeats: 50 });
    expect(res.status).toBe(200);
    expect(service.updateEvent).toHaveBeenCalledWith('e-1', { totalSeats: 50 }, { actor: ADMIN }); // [PHASE 4] + ctx
  });

  it('a PUT without currency does not reset it (no default on update)', async () => {
    const { app, service } = setup();
    await request(app).put('/api/events/e-1').send({ name: 'Renamed' });
    expect(service.updateEvent).toHaveBeenCalledWith('e-1', { name: 'Renamed' }, { actor: ADMIN }); // [PHASE 4] + ctx
  });
});
