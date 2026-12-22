import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app';
import { createTestUserWithToken } from '../helpers/auth';
import { resetDatabase } from '../helpers/db';

const FIXED_NOW = new Date('2026-12-15T12:00:00.000Z');

describe('Phase 1–4 Routes End-to-End (/api)', () => {
  const app = createApp({ clock: { now: () => FIXED_NOW } });
  let adminToken: string;
  let org1Id: string;
  let org1Token: string;
  let org2Id: string;
  let org2Token: string;
  let userId: string;
  let userToken: string;

  beforeEach(async () => {
    await resetDatabase();
    const admin = await createTestUserWithToken('ADMIN', 'admin@example.com');
    const org1 = await createTestUserWithToken('ORGANIZER', 'org1@example.com');
    const org2 = await createTestUserWithToken('ORGANIZER', 'org2@example.com');
    const user = await createTestUserWithToken('USER', 'user@example.com');
    adminToken = admin.token;
    org1Id = org1.user.id;
    org1Token = org1.token;
    org2Id = org2.user.id;
    org2Token = org2.token;
    userId = user.user.id;
    userToken = user.token;
  });

  it('wires organizer ownership, draft visibility, status, owner reassignment, and audit logs', async () => {
    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${org1Token}`)
      .send({
        code: 'ORG-01',
        name: 'Indie Night',
        venue: 'Studio Hall',
        category: 'concert',
        dateTime: '2027-06-01T18:00:00.000Z',
        ticketPrice: 50_000,
        seatsAvailable: 20,
        status: 'DRAFT',
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body).toMatchObject({ ownerId: org1Id, version: 1, status: 'DRAFT' });
    const eventId = createRes.body.id as string;

    // Draft visible to owner & admin, 404 to user & other organizer
    expect(
      (await request(app).get(`/api/events/${eventId}`).set('Authorization', `Bearer ${org1Token}`)).status,
    ).toBe(200);
    expect(
      (await request(app).get(`/api/events/${eventId}`).set('Authorization', `Bearer ${adminToken}`)).status,
    ).toBe(200);
    expect(
      (await request(app).get(`/api/events/${eventId}`).set('Authorization', `Bearer ${userToken}`)).status,
    ).toBe(404);
    expect(
      (await request(app).get(`/api/events/${eventId}`).set('Authorization', `Bearer ${org2Token}`)).status,
    ).toBe(404);

    // Publish and add seats as owner with If-Match
    const pubRes = await request(app)
      .put(`/api/events/${eventId}/status`)
      .set('Authorization', `Bearer ${org1Token}`)
      .set('If-Match', '"1"')
      .send({ status: 'PUBLISHED' });
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.version).toBe(2);

    const seatsRes = await request(app)
      .post(`/api/events/${eventId}/add-seats`)
      .set('Authorization', `Bearer ${org1Token}`)
      .send({ seats: 5 });
    expect(seatsRes.status).toBe(200);
    expect(seatsRes.body).toMatchObject({ seatsAvailable: 25, totalSeats: 25, version: 3 });

    // Other organizer gets 403 on write, organizer cannot call PUT /owner (403)
    expect(
      (
        await request(app)
          .put(`/api/events/${eventId}`)
          .set('Authorization', `Bearer ${org2Token}`)
          .send({ name: 'Hijack' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .put(`/api/events/${eventId}/owner`)
          .set('Authorization', `Bearer ${org1Token}`)
          .send({ ownerId: org2Id })
      ).status,
    ).toBe(403);

    // Admin reassigns owner; audit logs capture lifecycle
    const ownerRes = await request(app)
      .put(`/api/events/${eventId}/owner`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ownerId: org2Id });
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.body.ownerId).toBe(org2Id);

    const logsRes = await request(app)
      .get('/api/audit-logs')
      .query({ entityId: eventId })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.map((e: { action: string }) => e.action)).toEqual([
      'EVENT_OWNER_CHANGED',
      'EVENT_SEATS_ADDED',
      'EVENT_STATUS_CHANGED',
      'EVENT_CREATED',
    ]);
  });

  it('wires /api/users, /api/auth/logout, and Idempotency-Key booking replays', async () => {
    const usersRes = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(usersRes.status).toBe(200);
    expect(usersRes.body).toHaveLength(4);

    const roleRes = await request(app)
      .put(`/api/users/${userId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'ORGANIZER' });
    expect(roleRes.status).toBe(200);
    expect(roleRes.body.role).toBe('ORGANIZER');

    // Create published event and book idempotently
    const evt = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'IDEM-01',
        name: 'Gala',
        venue: 'Main Hall',
        category: 'theatre',
        dateTime: '2027-07-01T18:00:00.000Z',
        ticketPrice: 1000,
        seatsAvailable: 10,
      });
    expect(evt.status).toBe(201);

    const key = '11111111-1111-4111-8111-111111111111';
    const b1 = await request(app)
      .post(`/api/events/${evt.body.id}/book`)
      .set('Authorization', `Bearer ${userToken}`)
      .set('Idempotency-Key', key)
      .send({ tickets: 2 });
    expect(b1.status).toBe(201);
    expect(b1.headers['idempotent-replayed']).toBeUndefined();

    const b2 = await request(app)
      .post(`/api/events/${evt.body.id}/book`)
      .set('Authorization', `Bearer ${userToken}`)
      .set('Idempotency-Key', key)
      .send({ tickets: 2 });
    expect(b2.status).toBe(201);
    expect(b2.headers['idempotent-replayed']).toBe('true');
    expect(b2.body.id).toBe(b1.body.id);

    // Logout revokes token
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${userToken}`);
    expect(logoutRes.status).toBe(204);

    const afterLogout = await request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${userToken}`);
    expect(afterLogout.status).toBe(401);
  });
});
