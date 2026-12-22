/** Business rules for bookings. Change the numbers here; validation, docs and tests import them. */

/** Most tickets one booking may hold (anti-hoarding; also bounds totalPrice far below Int32). */
export const MAX_TICKETS_PER_BOOKING = 10;

const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;

/**
 * Cancellation closes this long before the event starts. 0 = allowed until the start (the old rule).
 * Overridable with the CANCELLATION_CUTOFF_HOURS env var (see config/env.ts).
 */
export const DEFAULT_CANCELLATION_CUTOFF_HOURS = 24;
export const MAX_CANCELLATION_CUTOFF_HOURS = 720; // 30 days
export const DEFAULT_CANCELLATION_CUTOFF_MS = DEFAULT_CANCELLATION_CUTOFF_HOURS * HOUR_MS;

/** How long a booking's Idempotency-Key is remembered; a retry after that books again. */
export const IDEMPOTENCY_KEY_TTL_MS = 24 * HOUR_MS;

/** Last moment a booking for an event starting at `eventStart` can be cancelled (exclusive). */
export function cancellationDeadline(eventStart: Date, cutoffMs: number): Date {
  return new Date(eventStart.getTime() - cutoffMs);
}

/** "24 hours", "1 hour", "90 minutes" — for error messages. */
export function describeCutoff(cutoffMs: number): string {
  if (cutoffMs % HOUR_MS === 0) {
    const hours = cutoffMs / HOUR_MS;
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  const minutes = Math.round(cutoffMs / MINUTE_MS);
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}
