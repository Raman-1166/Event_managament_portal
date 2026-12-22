import { describe, expect, it } from 'vitest';
import { createIdempotencyKey } from './idempotency';

// The backend accepts 1-255 chars of A-Za-z0-9_.:- (phase 2 rules).
const BACKEND_KEY = /^[A-Za-z0-9_.:-]{1,255}$/;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('createIdempotencyKey', () => {
  it('creates unique UUID v4 keys the backend accepts', () => {
    const keys = new Set(Array.from({ length: 50 }, () => createIdempotencyKey()));
    expect(keys.size).toBe(50);
    for (const key of keys) {
      expect(key).toMatch(UUID_V4);
      expect(key).toMatch(BACKEND_KEY);
    }
  });

  it('still works where crypto.randomUUID is missing (plain-http origins are not secure contexts)', () => {
    const original = crypto.randomUUID;
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    try {
      const key = createIdempotencyKey();
      expect(key).toMatch(UUID_V4);
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true });
    }
  });
});
