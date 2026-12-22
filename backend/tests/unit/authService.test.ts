import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthService } from '../../src/services/authService';
import type { UserRepository, UserRecord } from '../../src/repositories/userRepository';
import { ConflictError, UnauthorizedError } from '../../src/errors/AppError';

function createMockUserRepo(): UserRepository {
  return {
    findByEmail: vi.fn(),
    findById: vi.fn(),
    create: vi.fn(),
    list: vi.fn(),
    changeRole: vi.fn(),
  };
}

describe('AuthService', () => {
  let userRepo: ReturnType<typeof createMockUserRepo>;
  let authService: AuthService;

  beforeEach(() => {
    userRepo = createMockUserRepo();
    authService = new AuthService(userRepo, {
      jwtSecret: 'test-secret-key',
      jwtExpiresIn: '1h',
      saltRounds: 4,
    });
  });

  describe('register', () => {
    it('creates a USER with hashed password and returns token + safe user', async () => {
      vi.mocked(userRepo.findByEmail).mockResolvedValue(null);
      const now = new Date('2026-12-11T10:00:00.000Z');
      vi.mocked(userRepo.create).mockImplementation(async (data) => ({
        id: 'user-1',
        name: data.name,
        email: data.email,
        passwordHash: data.passwordHash,
        role: data.role,
        createdAt: now,
      }));

      const result = await authService.register({
        name: 'Alice',
        email: 'Alice@Example.com',
        password: 'Password123!',
      });

      expect(userRepo.findByEmail).toHaveBeenCalledWith('alice@example.com');
      expect(userRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Alice',
          email: 'alice@example.com',
          role: 'USER',
        }),
      );
      const createArg = vi.mocked(userRepo.create).mock.calls[0][0];
      expect(createArg.passwordHash).not.toBe('Password123!');
      expect(createArg.passwordHash.startsWith('$2')).toBe(true);

      expect(result.token).toBeTruthy();
      expect(result.user).toEqual({
        id: 'user-1',
        name: 'Alice',
        email: 'alice@example.com',
        role: 'USER',
        createdAt: now,
      });
      expect((result.user as unknown as Record<string, unknown>).passwordHash).toBeUndefined();
    });

    it('throws ConflictError when email already exists', async () => {
      const existing: UserRecord = {
        id: 'user-1',
        name: 'Alice',
        email: 'alice@example.com',
        passwordHash: '$2b$04$hash',
        role: 'USER',
        createdAt: new Date(),
      };
      vi.mocked(userRepo.findByEmail).mockResolvedValue(existing);

      await expect(
        authService.register({
          name: 'Alice Two',
          email: 'alice@example.com',
          password: 'Password123!',
        }),
      ).rejects.toBeInstanceOf(ConflictError);
      expect(userRepo.create).not.toHaveBeenCalled();
    });
  });

  describe('login', () => {
    it('returns token and safe user for valid credentials', async () => {
      vi.mocked(userRepo.findByEmail).mockResolvedValue(null);
      let storedHash = '';
      vi.mocked(userRepo.create).mockImplementation(async (data) => {
        storedHash = data.passwordHash;
        return {
          id: 'user-1',
          name: data.name,
          email: data.email,
          passwordHash: data.passwordHash,
          role: data.role,
          createdAt: new Date('2026-12-11T10:00:00.000Z'),
        };
      });

      await authService.register({
        name: 'Bob',
        email: 'bob@example.com',
        password: 'SecretPassword1',
      });

      vi.mocked(userRepo.findByEmail).mockResolvedValue({
        id: 'user-1',
        name: 'Bob',
        email: 'bob@example.com',
        passwordHash: storedHash,
        role: 'USER',
        createdAt: new Date('2026-12-11T10:00:00.000Z'),
      });

      const result = await authService.login({
        email: 'BOB@example.com',
        password: 'SecretPassword1',
      });

      expect(result.token).toBeTruthy();
      expect(result.user.email).toBe('bob@example.com');
      expect((result.user as unknown as Record<string, unknown>).passwordHash).toBeUndefined();
    });

    it('throws UnauthorizedError when email is not found', async () => {
      vi.mocked(userRepo.findByEmail).mockResolvedValue(null);

      await expect(
        authService.login({
          email: 'nobody@example.com',
          password: 'Password123!',
        }),
      ).rejects.toBeInstanceOf(UnauthorizedError);
    });

    it('throws UnauthorizedError when password is wrong', async () => {
      vi.mocked(userRepo.findByEmail).mockResolvedValue(null);
      let storedHash = '';
      vi.mocked(userRepo.create).mockImplementation(async (data) => {
        storedHash = data.passwordHash;
        return {
          id: 'user-1',
          name: data.name,
          email: data.email,
          passwordHash: data.passwordHash,
          role: data.role,
          createdAt: new Date(),
        };
      });
      await authService.register({
        name: 'Bob',
        email: 'bob@example.com',
        password: 'CorrectPassword',
      });

      vi.mocked(userRepo.findByEmail).mockResolvedValue({
        id: 'user-1',
        name: 'Bob',
        email: 'bob@example.com',
        passwordHash: storedHash,
        role: 'USER',
        createdAt: new Date(),
      });

      await expect(
        authService.login({
          email: 'bob@example.com',
          password: 'WrongPassword',
        }),
      ).rejects.toBeInstanceOf(UnauthorizedError);
    });
  });
});
