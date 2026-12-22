import { afterEach, describe, expect, it } from 'vitest';
import { DEV_FALLBACK_JWT_SECRET, getEnv } from '../../src/config/env';

const KEYS = ['NODE_ENV', 'JWT_SECRET', 'JWT_EXPIRES_IN', 'PORT', 'TRUST_PROXY'] as const;
type Key = (typeof KEYS)[number];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]])) as Record<Key, string | undefined>;

function setEnv(values: Partial<Record<Key, string | undefined>>): void {
  for (const key of KEYS) {
    const value = key in values ? values[key] : saved[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

afterEach(() => setEnv({}));

const STRONG_SECRET = 'q8Vw2nX5rT7yZ1bC4dF6gH9jK3mN0pQs';

describe('getEnv() — JWT secret hardening', () => {
  it('refuses to start in production without JWT_SECRET', () => {
    setEnv({ NODE_ENV: 'production', JWT_SECRET: undefined });
    expect(() => getEnv()).toThrow(/JWT_SECRET is required/);
  });

  it('refuses the old public fallback value in production', () => {
    setEnv({ NODE_ENV: 'production', JWT_SECRET: DEV_FALLBACK_JWT_SECRET });
    expect(() => getEnv()).toThrow(/at least 32 characters/);
  });

  it('refuses short secrets in production', () => {
    setEnv({ NODE_ENV: 'production', JWT_SECRET: 'short-secret' });
    expect(() => getEnv()).toThrow(/at least 32 characters/);
  });

  it('does not fall back when NODE_ENV is unset (typical PaaS default)', () => {
    setEnv({ NODE_ENV: undefined, JWT_SECRET: undefined });
    expect(() => getEnv()).toThrow(/JWT_SECRET is required/);
  });

  it.each(['test', 'development'])('still allows the local fallback when NODE_ENV=%s', (nodeEnv) => {
    setEnv({ NODE_ENV: nodeEnv, JWT_SECRET: undefined });
    expect(getEnv().jwtSecret).toBe(DEV_FALLBACK_JWT_SECRET);
  });

  it('accepts a strong secret in production', () => {
    setEnv({ NODE_ENV: 'production', JWT_SECRET: STRONG_SECRET });
    expect(getEnv().jwtSecret).toBe(STRONG_SECRET);
  });
});

describe('getEnv() — other settings', () => {
  it('reads a unit-less JWT_EXPIRES_IN as seconds ("3600" -> "3600s", not 3.6 s)', () => {
    setEnv({ NODE_ENV: 'test', JWT_EXPIRES_IN: '3600' });
    expect(getEnv().jwtExpiresIn).toBe('3600s');
  });

  it('keeps values that already carry a unit', () => {
    setEnv({ NODE_ENV: 'test', JWT_EXPIRES_IN: '2h' });
    expect(getEnv().jwtExpiresIn).toBe('2h');
  });

  it('rejects an invalid PORT instead of listening on NaN', () => {
    setEnv({ NODE_ENV: 'test', PORT: 'abc' });
    expect(() => getEnv()).toThrow(/PORT must be an integer/);
  });

  it('treats an empty PORT like an unset one (4000), as before', () => {
    setEnv({ NODE_ENV: 'test', PORT: '' });
    expect(getEnv().port).toBe(4000);
  });

  it('parses TRUST_PROXY as a hop count (default 0)', () => {
    setEnv({ NODE_ENV: 'test', TRUST_PROXY: undefined });
    expect(getEnv().trustProxyHops).toBe(0);
    setEnv({ NODE_ENV: 'test', TRUST_PROXY: '1' });
    expect(getEnv().trustProxyHops).toBe(1);
  });
});
