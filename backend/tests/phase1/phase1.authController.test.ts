import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { AuthController } from '../../src/controllers/authController';
import { ConflictError, NotFoundError, UnauthorizedError, ValidationError } from '../../src/errors/AppError';
import { asyncHandler, createErrorHandler } from '../../src/middleware/errorHandler';
import type { AuthService } from '../../src/services/authService';

/** Builds the login route around a fake service whose login() does `impl`. */
function appWithLogin(impl: () => Promise<unknown>) {
  const service = { login: impl, register: async () => ({}) } as unknown as AuthService;
  const app = express();
  app.use(express.json());
  app.post('/api/auth/login', asyncHandler(new AuthController(service).login));
  app.use(createErrorHandler(() => undefined));
  return app;
}

const credentials = { email: 'someone@example.com', password: 'whatever-123' };

describe('POST /api/auth/login — one error for every credential failure', () => {
  it('"user not found" (404) and "wrong password" (401) produce byte-identical responses', async () => {
    const notFound = await request(
      appWithLogin(async () => {
        throw new NotFoundError('User not found');
      }),
    )
      .post('/api/auth/login')
      .send(credentials);
    const wrongPassword = await request(
      appWithLogin(async () => {
        throw new UnauthorizedError('Incorrect password');
      }),
    )
      .post('/api/auth/login')
      .send(credentials);

    expect(notFound.status).toBe(401);
    expect(wrongPassword.status).toBe(401);
    expect(notFound.text).toBe(wrongPassword.text);
    expect(notFound.body).toEqual({ error: { code: 'UNAUTHORIZED', message: 'Invalid email or password' } });
  });

  it('a successful login is untouched', async () => {
    const res = await request(appWithLogin(async () => ({ token: 't', user: { id: 'u' } })))
      .post('/api/auth/login')
      .send(credentials);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ token: 't', user: { id: 'u' } });
  });

  it.each([
    ['ValidationError', new ValidationError('bad'), 400],
    ['ConflictError', new ConflictError('odd'), 409],
    ['an unexpected Error', new Error('database is down'), 500],
  ])('%s passes through unchanged (not disguised as bad credentials)', async (_name, error, status) => {
    const res = await request(
      appWithLogin(async () => {
        throw error;
      }),
    )
      .post('/api/auth/login')
      .send(credentials);
    expect(res.status).toBe(status);
  });

  it('a malformed request is still a 400 (says nothing about accounts)', async () => {
    const res = await request(appWithLogin(async () => ({}))).post('/api/auth/login').send({ email: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
