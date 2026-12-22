import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app';
import { createTestUserWithToken } from '../helpers/auth';
import { resetDatabase, testPrisma } from '../helpers/db';

const FIXED_NOW = new Date('2026-12-15T12:00:00.000Z');

describe('Events List & Search API (/api/events)', () => {
  const app = createApp({
    clock: { now: () => FIXED_NOW },
  });
  let userToken: string;

  beforeEach(async () => {
    await resetDatabase();
    const user = await createTestUserWithToken('USER', 'viewer@example.com');
    userToken = user.token;

    await testPrisma.event.createMany({
      data: [
        {
          code: 'PAST-01',
          name: 'Past Rock Show',
          venue: 'Old Stadium',
          category: 'concert',
          dateTime: new Date('2026-12-10T18:00:00.000Z'),
          ticketPrice: 1500,
          seatsAvailable: 50,
          totalSeats: 50,
        },
        {
          code: 'NOW-01',
          name: 'Starting Right Now',
          venue: 'Main Hall',
          category: 'conference',
          dateTime: new Date('2026-12-15T12:00:00.000Z'),
          ticketPrice: 2000,
          seatsAvailable: 30,
          totalSeats: 30,
        },
        {
          code: 'FUT-02',
          name: 'Spring Tech Conference',
          venue: 'Silicon Convention Center',
          category: 'conference',
          dateTime: new Date('2027-03-10T09:00:00.000Z'),
          ticketPrice: 5000,
          seatsAvailable: 120,
          totalSeats: 120,
        },
        {
          code: 'FUT-01',
          name: 'Midnight Jazz Gala',
          venue: 'Blue Note Arena',
          category: 'concert',
          dateTime: new Date('2027-01-20T20:00:00.000Z'),
          ticketPrice: 3000,
          seatsAvailable: 80,
          totalSeats: 80,
        },
        {
          code: 'FUT-03',
          name: 'National Finals Cup',
          venue: 'Metro Arena',
          category: 'sports',
          dateTime: new Date('2027-04-05T17:00:00.000Z'),
          ticketPrice: 7500,
          seatsAvailable: 200,
          totalSeats: 200,
        },
      ],
    });
  });

  describe('GET /api/events', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/events');
      expect(res.status).toBe(401);
    });

    it('returns only upcoming events (dateTime > now) sorted by dateTime ascending', async () => {
      const res = await request(app).get('/api/events').set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(3);
      expect(res.body.map((e: { code: string }) => e.code)).toEqual(['FUT-01', 'FUT-02', 'FUT-03']);
    });
  });

  describe('GET /api/events/search', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/events/search');
      expect(res.status).toBe(401);
    });

    it('supports case-insensitive partial match on name and venue', async () => {
      const res = await request(app)
        .get('/api/events/search')
        .query({ name: 'jazz', venue: 'NOTE' })
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].code).toBe('FUT-01');
    });

    it('filters by category and price range', async () => {
      const res = await request(app)
        .get('/api/events/search')
        .query({ category: 'concert', minPrice: '2000', maxPrice: '4000' })
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].code).toBe('FUT-01');
    });

    it('filters by dateFrom and dateTo range sorted ascending', async () => {
      const res = await request(app)
        .get('/api/events/search')
        .query({
          dateFrom: '2027-01-01T00:00:00.000Z',
          dateTo: '2027-03-31T23:59:59.999Z',
        })
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.map((e: { code: string }) => e.code)).toEqual(['FUT-01', 'FUT-02']);
    });

    it('combines all optional filters together', async () => {
      const res = await request(app)
        .get('/api/events/search')
        .query({
          name: 'Conference',
          venue: 'convention',
          category: 'conference',
          minPrice: '4000',
          maxPrice: '6000',
          dateFrom: '2027-01-01T00:00:00.000Z',
          dateTo: '2027-12-31T23:59:59.999Z',
        })
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].code).toBe('FUT-02');
    });

    it('returns 400 VALIDATION_ERROR for invalid category, price, or inverted ranges', async () => {
      const invalidQueries = [
        { category: 'invalid' },
        { minPrice: '-5' },
        { maxPrice: 'abc' },
        { minPrice: '5000', maxPrice: '1000' },
        { dateFrom: 'bad-date' },
        { dateFrom: '2027-05-01T00:00:00.000Z', dateTo: '2027-01-01T00:00:00.000Z' },
      ];

      for (const query of invalidQueries) {
        const res = await request(app)
          .get('/api/events/search')
          .query(query)
          .set('Authorization', `Bearer ${userToken}`);

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }
    });
  });
});
