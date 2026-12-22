import { createHash } from 'node:crypto';
import type { RevokedTokenRepository } from '../repositories/revokedTokenRepository';
import type { Clock } from '../types/domain';

/** Only hashes are stored, so a leaked denylist cannot be replayed as bearer tokens. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Tokens signed without `exp` never expire, so their revocation must never expire either. */
const NO_EXPIRY = new Date('9999-12-31T23:59:59.999Z');

export interface LogoutParams {
  token: string;
  userId: string;
  /** From the token's `exp` claim; null when the token has none. */
  expiresAt: Date | null;
}

/**
 * Server-side logout for stateless JWTs: the presented token goes on a denylist until it expires.
 * Revokes exactly that token (this device); other sessions of the same user stay logged in.
 */
export class SessionService {
  constructor(
    private readonly revokedTokens: RevokedTokenRepository,
    private readonly clock: Clock,
  ) {}

  async logout({ token, userId, expiresAt }: LogoutParams): Promise<void> {
    await this.revokedTokens.revoke({ tokenHash: hashToken(token), userId, expiresAt: expiresAt ?? NO_EXPIRY });
    // Housekeeping: rows for tokens that have expired anyway are dead weight.
    await this.revokedTokens.deleteExpired(this.clock.now());
  }

  isRevoked(token: string): Promise<boolean> {
    return this.revokedTokens.isRevoked(hashToken(token));
  }
}
