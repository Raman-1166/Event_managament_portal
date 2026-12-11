import { describe, it, expect, beforeEach } from 'vitest';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../src/app';
import { getEnv } from '../../src/config/env';
import { resetDatabase, testPrisma } from '../helpers/db';

async function createUserWithToken(role: 'USER' | 'ADMIN', email: string) {
  const passwordHash = await bcrypt.hash('Password123!', 4);
  const user = await testPrisma.user.create({
    data: {
      name: role === 'ADMIN' ? 'Admin User' : 'Regular User',
      email,
      passwordHash,
      role,
    },
  });
  const token = jwt.sign({ sub: user.id, email: user.email, role: user.role }, getEnv().jwtSecret, {
    expiresIn: '1h',
  });
  return { user, token };
}

const validEventPayload = {
  code: 'JAZZ-2027',
  name: 'Midnight Jazz Festival',
  venue: 'Blue Note Arena',
  category: 'concert',
  dateTime: '2027-04-20T19:30:00.000Z',
  ticketPrice: 4999,
  seatsAvailable: 250,
};

describe('Events CRUD API (/api/events)', () => {
  const app = createApp();
  let adminToken: string;
  let userToken: string;
  let userId: string;

  beforeEach(async () => {
    await resetDatabase();
    const admin = await createUserWithToken('ADMIN', 'admin@example.com');
    const user = await createUserWithToken('USER', 'user@example.com');
    adminToken = admin.token;
    userToken = user.token;
    userId = user.user.id;
  });

  describe('Auth & role guards', () => {
    it('returns 401 when no token is provided on POST /api/events', async () => {
      const res = await request(app).post('/api/events').send(validEventPayload);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 403 when a non-admin USER calls POST, PUT, or DELETE on events', async () => {
      const createRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${userToken}`)
        .send(validEventPayload);
      expect(createRes.status).toBe(403);
      expect(createRes.body.error.code).toBe('FORBIDDEN');

      const updateRes = await request(app)
        .put('/api/events/some-id')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ name: 'Nope' });
      expect(updateRes.status).toBe(403);

      const deleteRes = await request(app)
        .delete('/api/events/some-id')
        .set('Authorization', `Bearer ${userToken}`);
      expect(deleteRes.status).toBe(403);
    });
  });

  describe('POST /api/events', () => {
    it('allows ADMIN to create an event and returns 201', async () => {
      const res = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validEventPayload);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        code: 'JAZZ-2027',
        name: 'Midnight Jazz Festival',
        venue: 'Blue Note Arena',
        category: 'concert',
        ticketPrice: 4999,
        seatsAvailable: 250,
      });
      expect(res.body.id).toEqual(expect.any(String));
    });

    it('returns 409 CONFLICT when creating an event with an existing code', async () => {
      await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validEventPayload);

      const dupRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ...validEventPayload, name: 'Different Name' });

      expect(dupRes.status).toBe(409);
      expect(dupRes.body.error.code).toBe('CONFLICT');
    });

    it('returns 400 VALIDATION_ERROR for negative price, decimal seats, invalid category, or bad date', async () => {
      const invalidPayloads = [
        { ...validEventPayload, ticketPrice: -10 },
        { ...validEventPayload, ticketPrice: 12.5 },
        { ...validEventPayload, seatsAvailable: -1 },
        { ...validEventPayload, seatsAvailable: 2.5 },
        { ...validEventPayload, category: 'festival' },
        { ...validEventPayload, dateTime: 'not-a-date' },
        { ...validEventPayload, code: '' },
      ];

      for (const payload of invalidPayloads) {
        const res = await request(app)
          .post('/api/events')
          .set('Authorization', `Bearer ${adminToken}`)
          .send(payload);
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }
    });
  });

  describe('PUT /api/events/:id', () => {
    it('updates an event while keeping its own code', async () => {
      const created = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validEventPayload);

      const res = await request(app)
        .put(`/api/events/${created.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          code: 'JAZZ-2027',
          name: 'Midnight Jazz Encore',
          ticketPrice: 5500,
        });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe('Midnight Jazz Encore');
      expect(res.body.ticketPrice).toBe(5500);
      expect(res.body.code).toBe('JAZZ-2027');
    });

    it('returns 409 CONFLICT when updating an event to another event code', async () => {
      const first = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validEventPayload);

      await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ...validEventPayload, code: 'TECH-2027', name: 'Tech Conf' });

      const res = await request(app)
        .put(`/api/events/${first.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ code: 'TECH-2027' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT');
    });

    it('returns 404 NOT_FOUND when updating a non-existent event', async () => {
      const res = await request(app)
        .put('/api/events/non-existent-id')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Ghost Event' });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('DELETE /api/events/:id', () => {
    it('deletes an event that has no bookings and returns 204', async () => {
      const created = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validEventPayload);

      const delRes = await request(app)
        .delete(`/api/events/${created.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(delRes.status).toBe(204);
    });

    it('returns 404 NOT_FOUND when deleting a non-existent event', async () => {
      const res = await request(app)
        .delete('/api/events/non-existent-id')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('returns 409 CONFLICT when deleting an event that has existing bookings', async () => {
      const created = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validEventPayload);

      await testPrisma.booking.create({
        data: {
          userId,
          eventId: created.body.id,
          tickets: 2,
          totalPrice: 9998,
          status: 'CONFIRMED',
        },
      });

      const delRes = await request(app)
        .delete(`/api/events/${created.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(delRes.status).toBe(409);
      expect(delRes.body.error.code).toBe('CONFLICT');
    });
  });
});
