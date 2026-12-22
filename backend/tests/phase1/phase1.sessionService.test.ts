import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PrismaRevokedTokenRepository,
  type RevokedTokenEntry,
  type RevokedTokenRepository,
} from '../../src/repositories/revokedTokenRepository';
import { hashToken, SessionService } from '../../src/services/sessionService';
import { createTestDb, type TestDb } from './helpers/testDb';

const NOW = new Date('2026-12-21T10:00:00.000Z');
const clock = { now: () => NOW };

class InMemoryRevokedTokens implements RevokedTokenRepository {
  readonly rows = new Map<string, RevokedTokenEntry>();
  deleteExpiredCalls: Date[] = [];
  async revoke(entry: RevokedTokenEntry) {
    this.rows.set(entry.tokenHash, entry);
  }
  async isRevoked(tokenHash: string) {
    return this.rows.has(tokenHash);
  }
  async deleteExpired(now: Date) {
    this.deleteExpiredCalls.push(now);
    return 0;
  }
}

describe('SessionService (logout)', () => {
  it('stores only a SHA-256 of the token, until the token expires', async () => {
    const store = new InMemoryRevokedTokens();
    const expiresAt = new Date('2026-12-21T11:00:00.000Z');
    await new SessionService(store, clock).logout({ token: 'header.payload.sig', userId: 'u-1', expiresAt });
    const [row] = [...store.rows.values()];
    expect(row).toEqual({
      tokenHash: createHash('sha256').update('header.payload.sig').digest('hex'),
      userId: 'u-1',
      expiresAt,
    });
    expect(JSON.stringify(row)).not.toContain('header.payload.sig');
  });

  it('revokes exactly that token: other tokens (other devices) still work', async () => {
    const service = new SessionService(new InMemoryRevokedTokens(), clock);
    await service.logout({ token: 'token-A', userId: 'u-1', expiresAt: NOW });
    expect(await service.isRevoked('token-A')).toBe(true);
    expect(await service.isRevoked('token-B')).toBe(false);
  });

  it('a token without exp is revoked forever, and old rows are cleaned up on logout', async () => {
    const store = new InMemoryRevokedTokens();
    await new SessionService(store, clock).logout({ token: 't', userId: 'u-1', expiresAt: null });
    expect(store.rows.get(hashToken('t'))?.expiresAt.getUTCFullYear()).toBe(9999);
    expect(store.deleteExpiredCalls).toEqual([NOW]);
  });
});

describe('PrismaRevokedTokenRepository (real SQLite)', () => {
  let db: TestDb;
  beforeAll(async () => {
    db = await createTestDb();
  });
  afterAll(async () => db.cleanup());

  it('revoking the same token twice is a no-op, not a unique-constraint 500', async () => {
    const repo = new PrismaRevokedTokenRepository(db.prisma);
    const entry = { tokenHash: hashToken('twice'), userId: 'u-1', expiresAt: new Date('2030-01-01') };
    await repo.revoke(entry);
    await expect(repo.revoke(entry)).resolves.toBeUndefined();
    expect(await repo.isRevoked(entry.tokenHash)).toBe(true);
    expect(await repo.isRevoked(hashToken('never-revoked'))).toBe(false);
  });

  it('deleteExpired removes only rows whose token has expired anyway', async () => {
    const repo = new PrismaRevokedTokenRepository(db.prisma);
    await repo.revoke({ tokenHash: hashToken('old'), userId: 'u-1', expiresAt: new Date('2026-12-21T09:00:00Z') });
    await repo.revoke({ tokenHash: hashToken('live'), userId: 'u-1', expiresAt: new Date('2026-12-21T12:00:00Z') });
    expect(await repo.deleteExpired(NOW)).toBe(1);
    expect(await repo.isRevoked(hashToken('old'))).toBe(false);
    expect(await repo.isRevoked(hashToken('live'))).toBe(true);
  });
});
