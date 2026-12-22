import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app';
import { createTestUserWithToken } from '../helpers/auth';
import { resetDatabase, testPrisma } from '../helpers/db';

const FIXED_NOW = new Date('2026-12-15T12:00:00.000Z');

describe('Booking & Add-Seats API (/api/events/:id/book & /add-seats)', () => {
  const app = createApp({
    clock: { now: () => FIXED_NOW },
  });

  let adminToken: string;
  let userToken: string;
  let userId: string;
  let futureEventId: string;
  let pastEventId: string;
  let exactNowEventId: string;

  beforeEach(async () => {
    await resetDatabase();
    const admin = await createTestUserWithToken('ADMIN', 'admin@example.com');
    const user = await createTestUserWithToken('USER', 'buyer@example.com');
    adminToken = admin.token;
    userToken = user.token;
    userId = user.user.id;

    const futureEvent = await testPrisma.event.create({
      data: {
        code: 'LIVE-2027',
        name: 'Future Concert',
        venue: 'Grand Arena',
        category: 'concert',
        dateTime: new Date('2027-02-01T19:00:00.000Z'),
        ticketPrice: 2000,
        seatsAvailable: 5,
        totalSeats: 5,
      },
    });
    futureEventId = futureEvent.id;

    const pastEvent = await testPrisma.event.create({
      data: {
        code: 'OLD-2026',
        name: 'Past Show',
        venue: 'Old Theater',
        category: 'theatre',
        dateTime: new Date('2026-12-01T19:00:00.000Z'),
        ticketPrice: 1500,
        seatsAvailable: 10,
        totalSeats: 10,
      },
    });
    pastEventId = pastEvent.id;

    const exactNowEvent = await testPrisma.event.create({
      data: {
        code: 'NOW-2026',
        name: 'Starting Now',
        venue: 'City Hall',
        category: 'conference',
        dateTime: FIXED_NOW,
        ticketPrice: 1000,
        seatsAvailable: 10,
        totalSeats: 10,
      },
    });
    exactNowEventId = exactNowEvent.id;
  });

  describe('POST /api/events/:id/add-seats', () => {
    it('returns 401 without token and 403 for non-admin USER', async () => {
      const noAuth = await request(app)
        .post(`/api/events/${futureEventId}/add-seats`)
        .send({ seats: 10 });
      expect(noAuth.status).toBe(401);

      const userRes = await request(app)
        .post(`/api/events/${futureEventId}/add-seats`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ seats: 10 });
      expect(userRes.status).toBe(403);
    });

    it('returns 404 when event does not exist', async () => {
      const res = await request(app)
        .post('/api/events/non-existent/add-seats')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 10 });
      expect(res.status).toBe(404);
    });

    it('rejects invalid seat counts with 400 and leaves seatsAvailable unchanged', async () => {
      const invalidBodies = [{ seats: 0 }, { seats: -5 }, { seats: 2.5 }, { seats: '10' }, {}];

      for (const body of invalidBodies) {
        const res = await request(app)
          .post(`/api/events/${futureEventId}/add-seats`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send(body);
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }

      const evt = await testPrisma.event.findUniqueOrThrow({ where: { id: futureEventId } });
      expect(evt.seatsAvailable).toBe(5);
    });

    it('allows ADMIN to add positive integer seats', async () => {
      const res = await request(app)
        .post(`/api/events/${futureEventId}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 15 });

      expect(res.status).toBe(200);
      expect(res.body.seatsAvailable).toBe(20);
    });
  });

  describe('POST /api/events/:id/book', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).post(`/api/events/${futureEventId}/book`).send({ tickets: 1 });
      expect(res.status).toBe(401);
    });

    it('returns 404 when event does not exist', async () => {
      const res = await request(app)
        .post('/api/events/missing-event/book')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ tickets: 1 });
      expect(res.status).toBe(404);
    });

    it('rejects 0, negative, decimal, string, missing, and over-capacity ticket counts with 400 and leaves seatsAvailable unchanged', async () => {
      const invalidBodies = [
        { tickets: 0 },
        { tickets: -3 },
        { tickets: 1.5 },
        { tickets: '2' },
        {},
        { tickets: 6 },
      ];

      for (const body of invalidBodies) {
        const res = await request(app)
          .post(`/api/events/${futureEventId}/book`)
          .set('Authorization', `Bearer ${userToken}`)
          .send(body);

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }

      const evt = await testPrisma.event.findUniqueOrThrow({ where: { id: futureEventId } });
      expect(evt.seatsAvailable).toBe(5);
    });

    it('rejects booking past events or events starting at now (dateTime <= now) and leaves seatsAvailable unchanged', async () => {
      for (const eventId of [pastEventId, exactNowEventId]) {
        const res = await request(app)
          .post(`/api/events/${eventId}/book`)
          .set('Authorization', `Bearer ${userToken}`)
          .send({ tickets: 1 });

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');

        const evt = await testPrisma.event.findUniqueOrThrow({ where: { id: eventId } });
        expect(evt.seatsAvailable).toBe(10);
      }
    });

    it('creates a CONFIRMED booking with price snapshot, decrements seats, and preserves totalPrice after later event price edits', async () => {
      const bookRes = await request(app)
        .post(`/api/events/${futureEventId}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ tickets: 2 });

      expect(bookRes.status).toBe(201);
      expect(bookRes.body).toMatchObject({
        userId,
        eventId: futureEventId,
        tickets: 2,
        totalPrice: 4000,
        status: 'CONFIRMED',
        cancelledAt: null,
      });
      expect(new Date(bookRes.body.bookedAt).toISOString()).toBe(FIXED_NOW.toISOString());

      const afterBook = await testPrisma.event.findUniqueOrThrow({ where: { id: futureEventId } });
      expect(afterBook.seatsAvailable).toBe(3);

      // Admin later changes the ticket price; existing booking totalPrice must remain 4000.
      const updateRes = await request(app)
        .put(`/api/events/${futureEventId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ticketPrice: 9999 });
      expect(updateRes.status).toBe(200);

      const persistedBooking = await testPrisma.booking.findUniqueOrThrow({
        where: { id: bookRes.body.id },
      });
      expect(persistedBooking.totalPrice).toBe(4000);
    });

    it('prevents overselling when parallel booking requests race for the last seats', async () => {
      await testPrisma.event.update({
        where: { id: futureEventId },
        data: { seatsAvailable: 2 },
      });

      const buyers = await Promise.all([
        createTestUserWithToken('USER', 'b1@example.com'),
        createTestUserWithToken('USER', 'b2@example.com'),
        createTestUserWithToken('USER', 'b3@example.com'),
        createTestUserWithToken('USER', 'b4@example.com'),
        createTestUserWithToken('USER', 'b5@example.com'),
      ]);

      const responses = await Promise.all(
        buyers.map((buyer) =>
          request(app)
            .post(`/api/events/${futureEventId}/book`)
            .set('Authorization', `Bearer ${buyer.token}`)
            .send({ tickets: 1 }),
        ),
      );

      const statuses = responses.map((r) => r.status);
      const successes = statuses.filter((s) => s === 201);
      const rejections = statuses.filter((s) => s === 400);

      expect(successes).toHaveLength(2);
      expect(rejections).toHaveLength(3);

      const evt = await testPrisma.event.findUniqueOrThrow({ where: { id: futureEventId } });
      expect(evt.seatsAvailable).toBe(0);

      const bookings = await testPrisma.booking.findMany({
        where: { eventId: futureEventId, status: 'CONFIRMED' },
      });
      expect(bookings).toHaveLength(2);
    });
  });
});
