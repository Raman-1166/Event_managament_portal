import type { PrismaClient } from '@prisma/client';

export interface RevokedTokenEntry {
  /** SHA-256 (hex) of the raw JWT — the token itself is never stored. */
  tokenHash: string;
  userId: string;
  /** When the token would have expired anyway; the row is useless after that. */
  expiresAt: Date;
}

export interface RevokedTokenRepository {
  revoke(entry: RevokedTokenEntry): Promise<void>;
  isRevoked(tokenHash: string): Promise<boolean>;
  deleteExpired(now: Date): Promise<number>;
}

export class PrismaRevokedTokenRepository implements RevokedTokenRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async revoke({ tokenHash, userId, expiresAt }: RevokedTokenEntry): Promise<void> {
    // upsert: logging out twice with the same token is a no-op, not a P2002.
    await this.prisma.revokedToken.upsert({
      where: { tokenHash },
      create: { tokenHash, userId, expiresAt },
      update: {},
    });
  }

  async isRevoked(tokenHash: string): Promise<boolean> {
    const row = await this.prisma.revokedToken.findUnique({
      where: { tokenHash },
      select: { tokenHash: true },
    });
    return row !== null;
  }

  async deleteExpired(now: Date): Promise<number> {
    const { count } = await this.prisma.revokedToken.deleteMany({ where: { expiresAt: { lt: now } } });
    return count;
  }
}
