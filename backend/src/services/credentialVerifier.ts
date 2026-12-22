import { randomBytes } from 'node:crypto';
import { UnauthorizedError } from '../errors/AppError';

/** The ONE message for every failed login (unknown email, wrong password, unusable hash). */
export const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';

export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  compare(plain: string, hash: string): Promise<boolean>;
}

/**
 * Makes login cost the same whether or not the email is registered. The usual shape
 *
 *   const user = await users.findByEmail(email);
 *   if (!user) throw new UnauthorizedError(...);          // returns in ~1 ms
 *   if (!(await bcrypt.compare(password, user.passwordHash))) throw ...;  // ~60-100 ms
 *
 * leaks which emails exist through response time. Here an unknown email is still compared, against a
 * dummy hash made by the SAME hasher (same algorithm and cost), and every failure is the same 401.
 */
export class CredentialVerifier {
  private dummyHash: Promise<string> | undefined;

  constructor(private readonly hasher: PasswordHasher) {}

  async verify<TUser extends { passwordHash: string }>(user: TUser | null, password: string): Promise<TUser> {
    const hash = user ? user.passwordHash : await this.getDummyHash();
    // A malformed stored hash must look like a wrong password (401), not a 500 that marks the account.
    const matches = await this.hasher.compare(password, hash).catch(() => false);
    if (!user || !matches) {
      throw new UnauthorizedError(INVALID_CREDENTIALS_MESSAGE);
    }
    return user;
  }

  /** Optional: compute the dummy hash at startup so even the first unknown-email login is not slower. */
  async warmUp(): Promise<void> {
    await this.getDummyHash();
  }

  private getDummyHash(): Promise<string> {
    // Hash of a random secret nobody knows: it can never match a real login attempt.
    this.dummyHash ??= this.hasher.hash(randomBytes(32).toString('hex'));
    return this.dummyHash;
  }
}
