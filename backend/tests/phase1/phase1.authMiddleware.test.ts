import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import {
  createAuthenticateMiddleware,
  getVerifiedToken,
  type AuthenticateOptions,
} from '../../src/middleware/authMiddleware';
import { createErrorHandler } from '../../src/middleware/errorHandler';

const SECRET = 'unit-test-secret-unit-test-secret';
const claims = { sub: 'u-1', email: 'user@x.com', role: 'USER' };

function app(options?: AuthenticateOptions) {
  const a = express();
  a.get('/me', createAuthenticateMiddleware(SECRET, options), (req, res) => {
    const { token, expiresAt } = getVerifiedToken(res);
    res.json({ user: req.user, tokenLength: token.length, expiresAt });
  });
  a.get('/no-auth', (_req, res) => {
    getVerifiedToken(res); // throws: authenticate never ran
    res.json({ ok: true });
  });
  a.use(createErrorHandler(() => undefined));
  return a;
}

describe('authenticate — server-side revocation (logout)', () => {
  it('a revoked token is refused with 401, before the user lookup', async () => {
    const token = jwt.sign(claims, SECRET, { expiresIn: '1h' });
    const resolveUser = vi.fn();
    const isTokenRevoked = vi.fn(async (t: string) => t === token);
    const res = await request(app({ isTokenRevoked, resolveUser })).get('/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Token has been revoked');
    expect(isTokenRevoked).toHaveBeenCalledWith(token);
    expect(resolveUser).not.toHaveBeenCalled();
  });

  it('a token that is not revoked passes, and handlers can read it with its expiry', async () => {
    const token = jwt.sign(claims, SECRET, { expiresIn: '1h' });
    const { exp } = jwt.decode(token) as { exp: number };
    const res = await request(app({ isTokenRevoked: async () => false }))
      .get('/me')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({ id: 'u-1', email: 'user@x.com', role: 'USER' });
    expect(res.body.tokenLength).toBe(token.length);
    expect(res.body.expiresAt).toBe(new Date(exp * 1000).toISOString());
  });

  it('a token signed without exp reports expiresAt = null', async () => {
    const token = jwt.sign(claims, SECRET);
    const res = await request(app()).get('/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.expiresAt).toBeNull();
  });

  it('fails closed: a revocation-store error is a 500, never a pass', async () => {
    const token = jwt.sign(claims, SECRET, { expiresIn: '1h' });
    const res = await request(
      app({
        isTokenRevoked: async () => {
          throw new Error('db down');
        },
      }),
    )
      .get('/me')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(500);
  });

  it('getVerifiedToken outside an authenticated route -> 401', async () => {
    const res = await request(app()).get('/no-auth');
    expect(res.status).toBe(401);
  });
});
