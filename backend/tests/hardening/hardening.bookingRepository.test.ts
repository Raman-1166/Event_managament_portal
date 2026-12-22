import type { PrismaClient } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/errors/AppError';
import { PrismaBookingRepository } from '../../src/repositories/bookingRepository';

// Any property access means the guard let the request through to the database.
const untouchableDb = new Proxy(
  {},
  {
    get() {
      throw new Error('database must not be touched');
    },
  },
) as unknown as PrismaClient;

describe('PrismaBookingRepository — defense-in-depth ticket guard', () => {
  it.each([0, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects tickets=%s before opening a transaction',
    async (tickets) => {
      const repo = new PrismaBookingRepository(untouchableDb);
      await expect(
        repo.bookTicketsAtomically({ userId: 'u', eventId: 'e', tickets, now: new Date() }),
      ).rejects.toBeInstanceOf(ValidationError);
    },
  );
});
