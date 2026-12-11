import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app';
import { testPrisma } from '../helpers/db';

describe('Auth API (/api/auth)', () => {
  const app = createApp();

  beforeEach(async () => {
    await testPrisma.booking.deleteMany();
    await testPrisma.event.deleteMany();
    await testPrisma.user.deleteMany();
  });

  describe('POST /api/auth/register', () => {
    it('registers a new user with role USER and returns JWT + user without passwordHash', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Jane Doe',
        email: 'jane@example.com',
        password: 'Password123!',
      });

      expect(res.status).toBe(201);
      expect(res.body.token).toEqual(expect.any(String));
      expect(res.body.user).toMatchObject({
        name: 'Jane Doe',
        email: 'jane@example.com',
        role: 'USER',
      });
      expect(res.body.user.id).toEqual(expect.any(String));
      expect(res.body.user.passwordHash).toBeUndefined();
    });

    it('always assigns USER role even if ADMIN role is sent in body', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Sneaky User',
        email: 'sneaky@example.com',
        password: 'Password123!',
        role: 'ADMIN',
      });

      expect(res.status).toBe(201);
      expect(res.body.user.role).toBe('USER');
    });

    it('returns 409 CONFLICT when registering with an existing email', async () => {
      await request(app).post('/api/auth/register').send({
        name: 'Jane Doe',
        email: 'jane@example.com',
        password: 'Password123!',
      });

      const res = await request(app).post('/api/auth/register').send({
        name: 'Jane Duplicate',
        email: 'JANE@example.com',
        password: 'Password123!',
      });

      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        error: {
          code: 'CONFLICT',
          message: expect.any(String),
        },
      });
    });

    it('returns 400 VALIDATION_ERROR for invalid email, short password, or missing name', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: '',
        email: 'not-an-email',
        password: '123',
      });

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        error: {
          code: 'VALIDATION_ERROR',
          message: expect.any(String),
        },
      });
    });
  });

  describe('POST /api/auth/login', () => {
    it('logs in a registered user and returns JWT + user', async () => {
      await request(app).post('/api/auth/register').send({
        name: 'John Smith',
        email: 'john@example.com',
        password: 'Password123!',
      });

      const res = await request(app).post('/api/auth/login').send({
        email: 'john@example.com',
        password: 'Password123!',
      });

      expect(res.status).toBe(200);
      expect(res.body.token).toEqual(expect.any(String));
      expect(res.body.user).toMatchObject({
        name: 'John Smith',
        email: 'john@example.com',
        role: 'USER',
      });
      expect(res.body.user.passwordHash).toBeUndefined();
    });

    it('returns 401 UNAUTHORIZED for invalid password', async () => {
      await request(app).post('/api/auth/register').send({
        name: 'John Smith',
        email: 'john@example.com',
        password: 'Password123!',
      });

      const res = await request(app).post('/api/auth/login').send({
        email: 'john@example.com',
        password: 'WrongPassword!',
      });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: {
          code: 'UNAUTHORIZED',
          message: expect.any(String),
        },
      });
    });

    it('returns 401 UNAUTHORIZED for unknown email', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: 'unknown@example.com',
        password: 'Password123!',
      });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: {
          code: 'UNAUTHORIZED',
          message: expect.any(String),
        },
      });
    });

    it('returns 400 VALIDATION_ERROR when email or password is missing/invalid', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: 'bad',
        password: '',
      });

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        error: {
          code: 'VALIDATION_ERROR',
          message: expect.any(String),
        },
      });
    });
  });
});
