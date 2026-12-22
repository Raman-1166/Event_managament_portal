import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import { AuthController } from '../../src/controllers/authController';
import type { AuthService } from '../../src/services/authService';

function setup() {
  const service = {
    register: vi.fn(async (_input: unknown) => ({ token: 't', user: {} })),
    login: vi.fn(async (_input: unknown) => ({ token: 't', user: {} })),
  };
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() } as unknown as Response;
  return { controller: new AuthController(service as unknown as AuthService), service, res };
}
const req = (body: unknown) => ({ body }) as Request;

describe('AuthController — normalisation', () => {
  it('lower-cases and trims the email on register', async () => {
    const { controller, service, res } = setup();
    await controller.register(req({ name: 'A', email: '  Alice@Example.COM ', password: 'longenough' }), res);
    expect(service.register).toHaveBeenCalledWith({ name: 'A', email: 'alice@example.com', password: 'longenough' });
  });

  it('lower-cases the email on login too', async () => {
    const { controller, service, res } = setup();
    await controller.login(req({ email: 'ALICE@example.com', password: 'x' }), res);
    expect(service.login).toHaveBeenCalledWith({ email: 'alice@example.com', password: 'x' });
  });

  it('still strips a client-supplied role', async () => {
    const { controller, service, res } = setup();
    await controller.register(req({ name: 'E', email: 'e@x.com', password: 'longenough', role: 'ADMIN' }), res);
    expect(service.register.mock.calls[0]?.[0]).not.toHaveProperty('role');
  });
});

describe('AuthController — password policy', () => {
  it('rejects passwords shorter than 8 characters', async () => {
    const { controller, res } = setup();
    await expect(controller.register(req({ name: 'A', email: 'a@x.com', password: 'abc1234' }), res)).rejects.toBeInstanceOf(ZodError);
  });

  it('rejects passwords over 72 bytes (multi-byte characters count as bytes)', async () => {
    const { controller, res } = setup();
    const seventyFourBytes = 'é'.repeat(37); // 37 characters, 74 bytes
    await expect(controller.register(req({ name: 'A', email: 'a@x.com', password: seventyFourBytes }), res)).rejects.toBeInstanceOf(ZodError);
  });

  it('accepts exactly 72 bytes', async () => {
    const { controller, res } = setup();
    await expect(controller.register(req({ name: 'A', email: 'a@x.com', password: 'é'.repeat(36) }), res)).resolves.toBeUndefined();
  });

  it('login does not apply the new policy (existing 6-character passwords still work)', async () => {
    const { controller, res } = setup();
    await expect(controller.login(req({ email: 'a@x.com', password: 'abc123' }), res)).resolves.toBeUndefined();
  });
});
