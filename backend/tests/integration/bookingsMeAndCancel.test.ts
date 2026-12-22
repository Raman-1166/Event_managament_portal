import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app';
import { createTestUserWithToken } from '../helpers/auth';
import { resetDatabase, testPrisma } from '../helpers/db';

const FIXED_NOW = new Date('2026-12-15T12:00:00.000Z');

describe('My Bookings & Cancellation API (/api/bookings)', () => {
  const app = createApp({
    clock: { now: () => FIXED_NOW },
  });

  let user1Token: string;
  let user1Id: string;
  let user2Token: string;
  let user2Id: string;
  let futureEventId: string;
  let pastEventId: string;

  beforeEach(async () => {
    await resetDatabase();
    const u1 = await createTestUserWithToken('USER', 'alice@example.com');
    const u2 = await createTestUserWithToken('USER', 'bob@example.com');
    user1Token = u1.token;
    user1Id = u1.user.id;
    user2Token = u2.token;
    user2Id = u2.user.id;

    const futureEvent = await testPrisma.event.create({
      data: {
        code: 'SHOW-2027',
        name: 'Symphony Gala',
        venue: 'Royal Hall',
        category: 'concert',
        dateTime: new Date('2027-03-01T19:00:00.000Z'),
        ticketPrice: 3000,
        seatsAvailable: 10,
        totalSeats: 10,
      },
    });
    futureEventId = futureEvent.id;

    const pastEvent = await testPrisma.event.create({
      data: {
        code: 'PAST-2026',
        name: 'Already Started Show',
        venue: 'Old Theater',
        category: 'theatre',
        dateTime: new Date('2026-12-15T12:00:00.000Z'),
        ticketPrice: 2000,
        seatsAvailable: 5,
        totalSeats: 5,
      },
    });
    pastEventId = pastEvent.id;
  });

  describe('GET /api/bookings/me', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/bookings/me');
      expect(res.status).toBe(401);
    });

    it('returns empty array when user has no bookings', async () => {
      const res = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${user1Token}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('returns only the current user bookings with event summaries ordered newest first', async () => {
      const older = await testPrisma.booking.create({
        data: {
          userId: user1Id,
          eventId: pastEventId,
          tickets: 1,
          totalPrice: 2000,
          bookedAt: new Date('2026-12-01T10:00:00.000Z'),
          status: 'CONFIRMED',
        },
      });
      const newer = await testPrisma.booking.create({
        data: {
          userId: user1Id,
          eventId: futureEventId,
          tickets: 2,
          totalPrice: 6000,
          bookedAt: new Date('2026-12-10T10:00:00.000Z'),
          status: 'CONFIRMED',
        },
      });
      await testPrisma.booking.create({
        data: {
          userId: user2Id,
          eventId: futureEventId,
          tickets: 3,
          totalPrice: 9000,
          bookedAt: new Date('2026-12-11T10:00:00.000Z'),
          status: 'CONFIRMED',
        },
      });

      const res = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${user1Token}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(2);
      expect(res.body.map((b: { id: string }) => b.id)).toEqual([newer.id, older.id]);
      expect(res.body[0].event).toMatchObject({
        id: futureEventId,
        code: 'SHOW-2027',
        name: 'Symphony Gala',
        venue: 'Royal Hall',
        category: 'concert',
        dateTime: '2027-03-01T19:00:00.000Z',
        ticketPrice: 3000,
        currency: 'INR',
      });
    });
  });

  describe('POST /api/bookings/:id/cancel', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).post('/api/bookings/some-id/cancel');
      expect(res.status).toBe(401);
    });

    it('returns 404 when booking does not exist', async () => {
      const res = await request(app)
        .post('/api/bookings/missing-booking/cancel')
        .set('Authorization', `Bearer ${user1Token}`);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('returns 403 FORBIDDEN when a user tries to cancel another user booking', async () => {
      const bookRes = await request(app)
        .post(`/api/events/${futureEventId}/book`)
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ tickets: 2 });
      expect(bookRes.status).toBe(201);

      const cancelRes = await request(app)
        .post(`/api/bookings/${bookRes.body.id}/cancel`)
        .set('Authorization', `Bearer ${user2Token}`);

      expect(cancelRes.status).toBe(403);
      expect(cancelRes.body.error.code).toBe('FORBIDDEN');

      const booking = await testPrisma.booking.findUniqueOrThrow({
        where: { id: bookRes.body.id },
      });
      expect(booking.status).toBe('CONFIRMED');
      const evt = await testPrisma.event.findUniqueOrThrow({ where: { id: futureEventId } });
      expect(evt.seatsAvailable).toBe(8);
    });

    it('rejects cancelling a booking once the event has started (dateTime <= now)', async () => {
      const booking = await testPrisma.booking.create({
        data: {
          userId: user1Id,
          eventId: pastEventId,
          tickets: 2,
          totalPrice: 4000,
          bookedAt: new Date('2026-12-01T10:00:00.000Z'),
          status: 'CONFIRMED',
        },
      });

      const res = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${user1Token}`);

      expect([400, 409]).toContain(res.status);
      const updated = await testPrisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
      expect(updated.status).toBe('CONFIRMED');
      const evt = await testPrisma.event.findUniqueOrThrow({ where: { id: pastEventId } });
      expect(evt.seatsAvailable).toBe(5);
    });

    it('cancels a confirmed future booking, sets cancelledAt, returns seats, and rejects second cancel with 409', async () => {
      const bookRes = await request(app)
        .post(`/api/events/${futureEventId}/book`)
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ tickets: 4 });
      expect(bookRes.status).toBe(201);

      const cancelRes = await request(app)
        .post(`/api/bookings/${bookRes.body.id}/cancel`)
        .set('Authorization', `Bearer ${user1Token}`);

      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.status).toBe('CANCELLED');
      expect(new Date(cancelRes.body.cancelledAt).toISOString()).toBe(FIXED_NOW.toISOString());

      const evtAfterCancel = await testPrisma.event.findUniqueOrThrow({
        where: { id: futureEventId },
      });
      expect(evtAfterCancel.seatsAvailable).toBe(10);

      const secondCancelRes = await request(app)
        .post(`/api/bookings/${bookRes.body.id}/cancel`)
        .set('Authorization', `Bearer ${user1Token}`);

      expect(secondCancelRes.status).toBe(409);
      expect(secondCancelRes.body.error.code).toBe('BOOKING_ALREADY_CANCELLED');

      const evtAfterSecond = await testPrisma.event.findUniqueOrThrow({
        where: { id: futureEventId },
      });
      expect(evtAfterSecond.seatsAvailable).toBe(10);
    });

    it('restores seats only once when parallel cancel requests race', async () => {
      const bookRes = await request(app)
        .post(`/api/events/${futureEventId}/book`)
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ tickets: 3 });
      expect(bookRes.status).toBe(201);

      const responses = await Promise.all([
        request(app)
          .post(`/api/bookings/${bookRes.body.id}/cancel`)
          .set('Authorization', `Bearer ${user1Token}`),
        request(app)
          .post(`/api/bookings/${bookRes.body.id}/cancel`)
          .set('Authorization', `Bearer ${user1Token}`),
        request(app)
          .post(`/api/bookings/${bookRes.body.id}/cancel`)
          .set('Authorization', `Bearer ${user1Token}`),
      ]);

      const statuses = responses.map((r) => r.status);
      expect(statuses.filter((s) => s === 200)).toHaveLength(1);
      expect(statuses.filter((s) => s === 409)).toHaveLength(2);

      const evt = await testPrisma.event.findUniqueOrThrow({ where: { id: futureEventId } });
      expect(evt.seatsAvailable).toBe(10);
    });
  });
});
