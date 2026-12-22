import { Prisma } from '@prisma/client';
import express, { type ErrorRequestHandler } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ConflictError } from '../../src/errors/AppError';
import { createErrorHandler, errorHandler } from '../../src/middleware/errorHandler';

const prismaError = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError(`Simulated ${code}`, { code, clientVersion: 'test', meta });

function appForwarding(err: unknown, handler: ErrorRequestHandler = errorHandler) {
  const app = express();
  app.post('/x', (_req, _res, next) => next(err));
  app.use(handler);
  return app;
}

function jsonApp(limit?: string) {
  const app = express();
  app.use(express.json(limit ? { limit } : undefined));
  app.post('/x', (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

describe('errorHandler — Prisma race losers get 4xx, not 500', () => {
  it('P2002 (unique) -> 409 CONFLICT naming the field', async () => {
    const res = await request(appForwarding(prismaError('P2002', { target: ['code'] }))).post('/x');
    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({ code: 'CONFLICT', message: 'A record with this code already exists' });
  });

  it('P2003 (FK, e.g. delete-vs-book race) -> 409 CONFLICT', async () => {
    const res = await request(appForwarding(prismaError('P2003'))).post('/x');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('P2025 (record vanished) -> 404 NOT_FOUND', async () => {
    const res = await request(appForwarding(prismaError('P2025'))).post('/x');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('other Prisma codes stay 500 and are logged', async () => {
    const log = vi.fn();
    const err = prismaError('P2023');
    const res = await request(appForwarding(err, createErrorHandler(log))).post('/x');
    expect(res.status).toBe(500);
    expect(log).toHaveBeenCalledWith(err, expect.anything());
  });
});

describe('errorHandler — body-parser errors keep their 4xx status', () => {
  it('oversized body -> 413 PAYLOAD_TOO_LARGE', async () => {
    const res = await request(jsonApp('1kb'))
      .post('/x')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ blob: 'a'.repeat(2048) }));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('unsupported charset -> 415 UNSUPPORTED_MEDIA_TYPE', async () => {
    const res = await request(jsonApp()).post('/x').set('Content-Type', 'application/json; charset=latin1').send('{"a":1}');
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('malformed JSON keeps the exact previous response (backward compatible)', async () => {
    const res = await request(jsonApp()).post('/x').set('Content-Type', 'application/json').send('{"a":');
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({ code: 'VALIDATION_ERROR', message: 'Malformed JSON request body' });
  });
});

describe('errorHandler — validation, logging, existing behaviour', () => {
  it('Zod errors keep the old message and add per-field details', async () => {
    const parsed = z.object({ email: z.string(), tickets: z.number() }).safeParse({});
    const res = await request(appForwarding(parsed.error)).post('/x');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ code: 'VALIDATION_ERROR', message: 'Required; Required' });
    expect(res.body.error.details).toEqual([
      { path: 'email', message: 'Required' },
      { path: 'tickets', message: 'Required' },
    ]);
  });

  it('unexpected errors are logged once and answered with a generic 500', async () => {
    const log = vi.fn();
    const boom = new Error('DB connection lost');
    const res = await request(appForwarding(boom, createErrorHandler(log))).post('/x');
    expect(res.status).toBe(500);
    expect(res.body.error).toEqual({ code: 'INTERNAL_ERROR', message: 'Internal server error' });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]?.[0]).toBe(boom);
  });

  it('AppError responses are unchanged', async () => {
    const res = await request(appForwarding(new ConflictError('Event code already exists'))).post('/x');
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: { code: 'CONFLICT', message: 'Event code already exists' } });
  });
});
