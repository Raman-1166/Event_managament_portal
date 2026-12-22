import { describe, expect, it, vi } from 'vitest';
import { UnauthorizedError } from '../../src/errors/AppError';
import {
  CredentialVerifier,
  INVALID_CREDENTIALS_MESSAGE,
  type PasswordHasher,
} from '../../src/services/credentialVerifier';

/** Deterministic stand-in for bcrypt: hash(p) = "h:" + p. */
function fakeHasher() {
  const hasher = {
    hash: vi.fn(async (plain: string) => `h:${plain}`),
    compare: vi.fn(async (plain: string, hash: string) => hash === `h:${plain}`),
  } satisfies PasswordHasher;
  return hasher;
}

const alice = { id: 'u-1', email: 'alice@example.com', passwordHash: 'h:correct-horse' };

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (err) {
    return err as UnauthorizedError;
  }
  throw new Error('expected a rejection');
}

describe('CredentialVerifier — uniform, constant-work login check', () => {
  it('returns the user when the password matches', async () => {
    const verifier = new CredentialVerifier(fakeHasher());
    await expect(verifier.verify(alice, 'correct-horse')).resolves.toBe(alice);
  });

  it('unknown email STILL runs one hash comparison (against a dummy hash)', async () => {
    const hasher = fakeHasher();
    const verifier = new CredentialVerifier(hasher);
    await failure(verifier.verify(null, 'whatever'));
    expect(hasher.compare).toHaveBeenCalledTimes(1);
    const [, comparedHash] = hasher.compare.mock.calls[0] ?? [];
    expect(comparedHash).toMatch(/^h:[0-9a-f]{64}$/); // made by the same hasher, from a random secret
  });

  it('unknown email and wrong password fail identically', async () => {
    const verifier = new CredentialVerifier(fakeHasher());
    const unknown = await failure(verifier.verify(null, 'correct-horse'));
    const wrong = await failure(verifier.verify(alice, 'wrong'));
    for (const err of [unknown, wrong]) {
      expect(err).toBeInstanceOf(UnauthorizedError);
      expect(err.statusCode).toBe(401);
      expect(err.message).toBe(INVALID_CREDENTIALS_MESSAGE);
    }
    expect(unknown.code).toBe(wrong.code);
  });

  it('a malformed stored hash is a 401, not a 500 that would mark the account', async () => {
    const hasher = fakeHasher();
    hasher.compare.mockRejectedValueOnce(new Error('Invalid salt'));
    const err = await failure(new CredentialVerifier(hasher).verify(alice, 'correct-horse'));
    expect(err).toBeInstanceOf(UnauthorizedError);
  });

  it('computes the dummy hash once, and warmUp() can do it ahead of time', async () => {
    const hasher = fakeHasher();
    const verifier = new CredentialVerifier(hasher);
    await verifier.warmUp();
    expect(hasher.hash).toHaveBeenCalledTimes(1);
    await failure(verifier.verify(null, 'a'));
    await failure(verifier.verify(null, 'b'));
    expect(hasher.hash).toHaveBeenCalledTimes(1);
    expect(hasher.compare).toHaveBeenCalledTimes(2);
  });
});
