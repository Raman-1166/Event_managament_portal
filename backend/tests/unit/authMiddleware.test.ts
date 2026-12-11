import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, it, expect } from 'vitest';
import { createAuthenticateMiddleware, requireRole } from '../../src/middleware/authMiddleware';
import { errorHandler } from '../../src/middleware/errorHandler';

const TEST_SECRET = 'middleware-test-secret';

function signTestToken(
  role: 'USER' | 'ADMIN',
  expiresIn: jwt.SignOptions['expiresIn'] = '1h',
): string {
  const email = role === 'ADMIN' ? 'admin@example.com' : 'u1@example.com';
  const sub = role === 'ADMIN' ? 'a1' : 'u1';
  return jwt.sign({ sub, email, role }, TEST_SECRET, { expiresIn });
}

function createTestServer() {
  const app = express();
  const authenticate = createAuthenticateMiddleware(TEST_SECRET);

  app.get('/protected', authenticate, (req, res) => {
    res.status(200).json({ user: req.user });
  });

  app.get('/admin-only', authenticate, requireRole('ADMIN'), (req, res) => {
    res.status(200).json({ ok: true, user: req.user });
  });

  app.get('/unguarded-role', requireRole('ADMIN'), (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.use(errorHandler);
  return app;
}

describe('Auth & Role Guard Middleware', () => {
  const app = createTestServer();

  it('returns 401 when Authorization header is missing', async () => {
    const res = await request(app).get('/protected');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: expect.any(String),
      },
    });
  });

  it('returns 401 when Authorization header is not Bearer format', async () => {
    const res = await request(app).get('/protected').set('Authorization', 'Basic abc123');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 401 when JWT token is tampered or invalid', async () => {
    const res = await request(app)
      .get('/protected')
      .set('Authorization', 'Bearer invalid.jwt.token');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 401 when JWT token is expired', async () => {
    const expiredToken = signTestToken('USER', -10);

    const res = await request(app).get('/protected').set('Authorization', `Bearer ${expiredToken}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('attaches req.user and allows access for a valid JWT', async () => {
    const token = signTestToken('USER');

    const res = await request(app).get('/protected').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({
      id: 'u1',
      email: 'u1@example.com',
      role: 'USER',
    });
  });

  it('returns 403 FORBIDDEN when a USER accesses an ADMIN-only route', async () => {
    const userToken = signTestToken('USER');

    const res = await request(app).get('/admin-only').set('Authorization', `Bearer ${userToken}`);

    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      error: {
        code: 'FORBIDDEN',
        message: expect.any(String),
      },
    });
  });

  it('allows access when an ADMIN accesses an ADMIN-only route', async () => {
    const adminToken = signTestToken('ADMIN');

    const res = await request(app).get('/admin-only').set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.user.role).toBe('ADMIN');
  });

  it('returns 401 when requireRole is called without authenticated user', async () => {
    const res = await request(app).get('/unguarded-role');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });
});
