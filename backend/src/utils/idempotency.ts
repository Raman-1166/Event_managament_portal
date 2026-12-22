import { createHash } from 'node:crypto';
import { AppError, ValidationError } from '../errors/AppError';

/**
 * Safe retries for POST /api/events/{id}/book, following the IETF draft "The Idempotency-Key HTTP Header
 * Field" (draft-ietf-httpapi-idempotency-key-header): the client sends a unique key per booking attempt
 * and re-sends the SAME key when it retries (timeout, network error, double click).
 */
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';
/** Set on a replayed response (the same convention Stripe uses), so clients can tell. */
export const IDEMPOTENT_REPLAYED_HEADER = 'Idempotent-Replayed';
export const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

/** UUIDs, ULIDs, base64url and "namespace:value" keys fit; spaces, commas and non-ASCII do not. */
const KEY_PATTERN = new RegExp(`^[A-Za-z0-9_.:-]{1,${MAX_IDEMPOTENCY_KEY_LENGTH}}$`);

/**
 * Header value -> key. undefined when the header is absent (the key is optional, so old clients keep
 * working). Accepts the draft's quoted sf-string form ("...") as well as a bare token.
 */
export function parseIdempotencyKey(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim();
  const key = value.length >= 2 && value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value;
  if (!KEY_PATTERN.test(key)) {
    throw new ValidationError(
      `${IDEMPOTENCY_KEY_HEADER} must be 1-${MAX_IDEMPOTENCY_KEY_LENGTH} characters of A-Z a-z 0-9 _ . : - (a UUID is recommended)`,
    );
  }
  return key;
}

/** What "the same request" means for a booking: same event, same ticket count. */
export function fingerprintBookingRequest(eventId: string, tickets: number): string {
  return createHash('sha256').update(JSON.stringify({ eventId, tickets }), 'utf8').digest('hex');
}

/** The key was already used for a DIFFERENT request (422, as the draft recommends). */
export class IdempotencyKeyMismatchError extends AppError {
  constructor() {
    super(
      422,
      'IDEMPOTENCY_KEY_MISMATCH',
      `This ${IDEMPOTENCY_KEY_HEADER} was already used for a different booking request; use a new key`,
    );
  }
}
