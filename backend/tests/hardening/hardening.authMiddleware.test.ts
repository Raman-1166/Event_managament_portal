import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import {
  createAuthenticateMiddleware,
  requireRole,
  type AuthenticateOptions,
} from '../../src/middleware/authMiddleware';
import { createErrorHandler } from '../../src/middleware/errorHandler';

const SECRET = 'unit-test-secret-unit-test-secret';
const sign = (claims: object, options: jwt.SignOptions = {}) => jwt.sign(claims, SECRET, options);
const adminClaims = { sub: 'u-1', email: 'admin@x.com', role: 'ADMIN' };

function app(options?: AuthenticateOptions) {
  const a = express();
  a.get('/me', createAuthenticateMiddleware(SECRET, options), (req, res) => {
    res.json({ user: req.user });
  });
  a.get('/admin', createAuthenticateMiddleware(SECRET, options), requireRole('ADMIN'), (_req, res) => {
    res.json({ ok: true });
  });
  a.use(createErrorHandler(() => undefined));
  return a;
}

describe('authenticate — token checks', () => {
  it('accepts the scheme case-insensitively ("bearer")', async () => {
    const res = await request(app()).get('/me').set('Authorization', `bearer ${sign(adminClaims)}`);
    expect(res.status).toBe(200);
  });

  it('pins HS256: an HS512 token signed with the right secret is rejected', async () => {
    const res = await request(app()).get('/me').set('Authorization', `Bearer ${sign(adminClaims, { algorithm: 'HS512' })}`);
    expect(res.status).toBe(401);
  });

  it('rejects tokens signed with a different secret', async () => {
    const forged = jwt.sign(adminClaims, 'dev-secret-change-me');
    const res = await request(app()).get('/admin').set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  it('without resolveUser it behaves exactly as before (claims from the token)', async () => {
    const res = await request(app()).get('/me').set('Authorization', `Bearer ${sign(adminClaims)}`);
    expect(res.body.user).toEqual({ id: 'u-1', email: 'admin@x.com', role: 'ADMIN' });
  });
});

describe('authenticate — resolveUser (database is the source of truth)', () => {
  it('deleted user -> 401 instead of a 500 later (FK error) or silent access', async () => {
    const res = await request(app({ resolveUser: async () => null }))
      .get('/me')
      .set('Authorization', `Bearer ${sign(adminClaims)}`);
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('User no longer exists');
  });

  it('demoted admin loses admin routes immediately, even with an ADMIN token', async () => {
    const resolveUser = vi.fn(async (id: string) => ({ id, email: 'admin@x.com', role: 'USER' as const }));
    const res = await request(app({ resolveUser })).get('/admin').set('Authorization', `Bearer ${sign(adminClaims)}`);
    expect(res.status).toBe(403);
    expect(resolveUser).toHaveBeenCalledWith('u-1');
  });

  it('database failure surfaces as 500 through the error handler', async () => {
    const res = await request(app({ resolveUser: async () => Promise.reject(new Error('db down')) }))
      .get('/me')
      .set('Authorization', `Bearer ${sign(adminClaims)}`);
    expect(res.status).toBe(500);
  });

  it('does not call the database when the token itself is invalid', async () => {
    const resolveUser = vi.fn(async () => null);
    await request(app({ resolveUser })).get('/me').set('Authorization', 'Bearer not-a-jwt');
    expect(resolveUser).not.toHaveBeenCalled();
  });
});
