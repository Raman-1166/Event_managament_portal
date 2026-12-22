import { ValidationError } from '../errors/AppError';

/**
 * Phase 4 optimistic concurrency. Clients send the event's `version` (from the JSON body) back as
 * `If-Match: "3"`; the write then fails with 412 if someone else changed the event in the meantime.
 *
 * Deliberately simple: one strong version per request. `*` (or no header) means "no precondition", so
 * clients that predate Phase 4 keep working. Weak tags (W/"...") never satisfy If-Match (RFC 9110 strong
 * comparison) and lists are not supported: both are rejected with a 400 that says what to send instead.
 * Note: this is the event's version, not the automatic `ETag` that Express puts on GET responses.
 */
export const IF_MATCH_HEADER = 'If-Match';

const VERSION_TAG = /^(?:"(\d{1,15})"|(\d{1,15}))$/;

export function parseIfMatch(value: string | undefined): number | undefined {
  const trimmed = value?.trim() ?? '';
  if (trimmed === '' || trimmed === '*') return undefined;
  const match = VERSION_TAG.exec(trimmed);
  const digits = match?.[1] ?? match?.[2];
  if (digits === undefined) {
    throw new ValidationError(`If-Match must be the event's current version, e.g. If-Match: "3" (got: ${trimmed.slice(0, 40)})`);
  }
  return Number(digits);
}
