import type { Request, Response } from 'express';
import { describe, it, expect, vi } from 'vitest';
import { UnauthorizedError, ValidationError } from '../../src/errors/AppError';
import { errorHandler } from '../../src/middleware/errorHandler';
import { SystemClock } from '../../src/utils/clock';
import { runWithSqliteRetry } from '../../src/utils/prismaTransaction';
import { getRouteParam, requireAuthenticatedUser } from '../../src/utils/requestParams';

describe('Backend utilities and error handler edge cases', () => {
  it('SystemClock.now returns a valid Date near current time', () => {
    const clock = new SystemClock();
    const before = Date.now();
    const now = clock.now();
    const after = Date.now();

    expect(now).toBeInstanceOf(Date);
    expect(now.getTime()).toBeGreaterThanOrEqual(before);
    expect(now.getTime()).toBeLessThanOrEqual(after);
  });

  it('runWithSqliteRetry retries transient SQLite conflicts and stops on permanent errors', async () => {
    const transientOp = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce({ code: 'P2034', message: 'write conflict' })
      .mockResolvedValueOnce('ok');

    await expect(runWithSqliteRetry(transientOp, 3)).resolves.toBe('ok');
    expect(transientOp).toHaveBeenCalledTimes(2);

    const permanentOp = vi.fn<() => Promise<string>>().mockRejectedValue(new Error('fatal'));
    await expect(runWithSqliteRetry(permanentOp, 3)).rejects.toThrow('fatal');
    expect(permanentOp).toHaveBeenCalledTimes(1);
  });

  it('getRouteParam and requireAuthenticatedUser enforce valid inputs', () => {
    expect(() => getRouteParam(undefined, 'id')).toThrow(ValidationError);
    expect(() => getRouteParam(['a', 'b'], 'id')).toThrow(ValidationError);
    expect(() => getRouteParam('   ', 'id')).toThrow(ValidationError);
    expect(getRouteParam(' evt-1 ', 'id')).toBe('evt-1');

    expect(() => requireAuthenticatedUser({} as Request)).toThrow(UnauthorizedError);
  });

  it('errorHandler returns 500 INTERNAL_ERROR for unexpected errors', () => {
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res = { status } as unknown as Response;

    errorHandler(new Error('unexpected failure'), {} as Request, res, vi.fn());

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
    });
  });
});
