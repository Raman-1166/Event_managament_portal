import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app';
import { createTestUserWithToken } from '../helpers/auth';
import { resetDatabase, testPrisma } from '../helpers/db';

describe('Backend Hardening & OpenAPI Docs', () => {
  const app = createApp();

  beforeEach(async () => {
    await resetDatabase();
  });

  it('returns 200 ok on GET /api/health', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('serves OpenAPI 3.0 spec on GET /api/openapi.json and Swagger HTML on GET /api/docs', async () => {
    const specRes = await request(app).get('/api/openapi.json');
    expect(specRes.status).toBe(200);
    expect(specRes.body.openapi).toBe('3.0.3');
    expect(specRes.body.paths).toMatchObject({
      '/api/auth/register': expect.any(Object),
      '/api/auth/login': expect.any(Object),
      '/api/events': expect.any(Object),
      '/api/events/search': expect.any(Object),
      '/api/events/{id}': expect.any(Object),
      '/api/events/{id}/add-seats': expect.any(Object),
      '/api/events/{id}/book': expect.any(Object),
      '/api/bookings/me': expect.any(Object),
      '/api/bookings/{id}/cancel': expect.any(Object),
    });

    const docsRes = await request(app).get('/api/docs');
    expect(docsRes.status).toBe(200);
    expect(docsRes.headers['content-type']).toContain('text/html');
    expect(docsRes.text).toContain('/api/openapi.json');
  });

  it('returns 400 VALIDATION_ERROR for malformed JSON request bodies', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "bad-json"');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: expect.any(String),
      },
    });
  });

  it('returns 404 NOT_FOUND JSON error for unknown routes', async () => {
    const res = await request(app).get('/api/unknown-endpoint');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: expect.any(String),
      },
    });
  });

  it('rejects empty PUT /api/events/:id payload with 400 and allows updating venue', async () => {
    const admin = await createTestUserWithToken('ADMIN', 'admin@example.com');
    const event = await testPrisma.event.create({
      data: {
        code: 'UPD-1',
        name: 'Summit',
        venue: 'Old Venue',
        category: 'conference',
        dateTime: new Date('2027-05-01T10:00:00.000Z'),
        ticketPrice: 1000,
        seatsAvailable: 50,
        totalSeats: 50,
      },
    });

    const emptyRes = await request(app)
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({});
    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.error.code).toBe('VALIDATION_ERROR');

    const venueRes = await request(app)
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ venue: '  New Convention Center  ' });
    expect(venueRes.status).toBe(200);
    expect(venueRes.body.venue).toBe('New Convention Center');
  });
});
