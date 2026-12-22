import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { BookingController } from '../../src/controllers/bookingController';
import { asyncHandler, createErrorHandler } from '../../src/middleware/errorHandler';
import type { BookingService } from '../../src/services/bookingService';
import { IdempotencyKeyMismatchError } from '../../src/utils/idempotency';

const booking = {
  id: 'b-1',
  userId: 'u-1',
  eventId: 'e-1',
  tickets: 2,
  totalPrice: 100_000,
  bookedAt: new Date('2030-01-01T00:00:00.000Z'),
  status: 'CONFIRMED',
  cancelledAt: null,
};

function setup() {
  const service = {
    bookTickets: vi.fn(async (_userId: string, _eventId: string, tickets: number) => ({ ...booking, tickets })),
    bookTicketsIdempotent: vi.fn(async (_userId: string, _eventId: string, tickets: number, key: string) => {
      if (key === 'reused-key') throw new IdempotencyKeyMismatchError();
      return { booking: { ...booking, tickets }, replayed: key === 'seen-key' };
    }),
  };
  const controller = new BookingController(service as unknown as BookingService);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u-1', email: 'someone@example.com', role: 'USER' };
    next();
  });
  app.post('/api/events/:id/book', asyncHandler(controller.book));
  app.use(createErrorHandler(() => undefined));
  return { app, service };
}

describe('POST /api/events/:id/book', () => {
  it('without Idempotency-Key: the old path, 201, no replay header', async () => {
    const { app, service } = setup();
    const res = await request(app).post('/api/events/e-1/book').send({ tickets: 2 });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe('b-1');
    expect(res.headers['idempotent-replayed']).toBeUndefined();
    expect(service.bookTickets).toHaveBeenCalledWith('u-1', 'e-1', 2);
    expect(service.bookTicketsIdempotent).not.toHaveBeenCalled();
  });

  it('with a key: the idempotent path, 201', async () => {
    const { app, service } = setup();
    const res = await request(app).post('/api/events/e-1/book').set('Idempotency-Key', 'new-key').send({ tickets: 2 });
    expect(res.status).toBe(201);
    expect(res.headers['idempotent-replayed']).toBeUndefined();
    expect(service.bookTicketsIdempotent).toHaveBeenCalledWith('u-1', 'e-1', 2, 'new-key');
    expect(service.bookTickets).not.toHaveBeenCalled();
  });

  it('a replay: same 201 and body, plus Idempotent-Replayed: true', async () => {
    const res = await request(setup().app).post('/api/events/e-1/book').set('Idempotency-Key', 'seen-key').send({ tickets: 2 });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe('b-1');
    expect(res.headers['idempotent-replayed']).toBe('true');
  });

  it('key reused for a different request -> 422 IDEMPOTENCY_KEY_MISMATCH', async () => {
    const res = await request(setup().app).post('/api/events/e-1/book').set('Idempotency-Key', 'reused-key').send({ tickets: 2 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_MISMATCH');
  });

  it('a malformed key -> 400 and nothing is booked', async () => {
    const { app, service } = setup();
    const res = await request(app).post('/api/events/e-1/book').set('Idempotency-Key', 'has spaces').send({ tickets: 2 });
    expect(res.status).toBe(400);
    expect(service.bookTickets).not.toHaveBeenCalled();
    expect(service.bookTicketsIdempotent).not.toHaveBeenCalled();
  });

  it('11 tickets -> 400 with the limit in the message; nothing is booked', async () => {
    const { app, service } = setup();
    const res = await request(app).post('/api/events/e-1/book').send({ tickets: 11 });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('at most 10 tickets');
    expect(service.bookTickets).not.toHaveBeenCalled();
  });
});
