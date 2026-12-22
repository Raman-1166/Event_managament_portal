import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { getEnv } from '../../src/config/env';
import app from '../../src/index';
import { containsInsensitive } from '../../src/utils/prismaFilters';

const KEYS = [
  'DATABASE_URL',
  'DATABASE_URL_POOLED',
  'VERCEL',
  'VERCEL_URL',
  'VERCEL_PROJECT_PRODUCTION_URL',
  'TRUST_PROXY',
  'CORS_ORIGIN',
] as const;

type Key = (typeof KEYS)[number];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]])) as Record<
  Key,
  string | undefined
>;

function restoreEnv(): void {
  for (const key of KEYS) {
    const value = saved[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

afterEach(restoreEnv);

describe('PostgreSQL & Vercel helpers', () => {
  it('containsInsensitive uses plain contains for SQLite and insensitive mode for PostgreSQL', () => {
    delete process.env.DATABASE_URL_POOLED;
    process.env.DATABASE_URL = 'file:./test.db';
    expect(containsInsensitive('Jazz')).toEqual({ contains: 'Jazz' });

    process.env.DATABASE_URL = 'postgresql://user:pass@db.prisma.io:5432/postgres';
    expect(containsInsensitive('Jazz')).toEqual({ contains: 'Jazz', mode: 'insensitive' });

    process.env.DATABASE_URL = 'file:./test.db';
    process.env.DATABASE_URL_POOLED = 'postgres://user:pass@pooled.db.prisma.io:5432/postgres';
    expect(containsInsensitive('Hall')).toEqual({ contains: 'Hall', mode: 'insensitive' });
  });

  it('defaults trustProxyHops to 1 and derives CORS origin on Vercel', () => {
    process.env.VERCEL = '1';
    process.env.VERCEL_PROJECT_PRODUCTION_URL = 'event-portal.vercel.app';
    delete process.env.TRUST_PROXY;
    delete process.env.CORS_ORIGIN;

    const env = getEnv();
    expect(env.trustProxyHops).toBe(1);
    expect(env.corsOrigin).toBe('https://event-portal.vercel.app');
  });

  it('Vercel Express entrypoint handles /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});
