import { describe, expect, it } from 'vitest';
import { AppError, ValidationError } from '../../src/errors/AppError';
import {
  IdempotencyKeyMismatchError,
  fingerprintBookingRequest,
  parseIdempotencyKey,
} from '../../src/utils/idempotency';

const UUID = '8e03978e-40d5-43e8-bc93-6894a57f9324';

describe('parseIdempotencyKey (Idempotency-Key header)', () => {
  it('no header -> undefined (the key is optional, old clients keep working)', () => {
    expect(parseIdempotencyKey(undefined)).toBeUndefined();
  });

  it('accepts a UUID, and the quoted form used by the IETF draft (RFC 8941 sf-string)', () => {
    expect(parseIdempotencyKey(UUID)).toBe(UUID);
    expect(parseIdempotencyKey(`"${UUID}"`)).toBe(UUID);
    expect(parseIdempotencyKey('order:2030-01_retry.1')).toBe('order:2030-01_retry.1');
  });

  it('accepts up to 255 characters', () => {
    expect(parseIdempotencyKey('k'.repeat(255))).toHaveLength(255);
  });

  it.each([
    ['empty', ''],
    ['empty quotes', '""'],
    ['a space (also what Node makes of a repeated header: "a, b")', 'a, b'],
    ['256 characters', 'k'.repeat(256)],
    ['non-ASCII', 'ключ'],
    ['a stray quote', `"${UUID}`],
  ])('rejects %s with a 400', (_label, value) => {
    expect(() => parseIdempotencyKey(value)).toThrow(ValidationError);
  });
});

describe('fingerprintBookingRequest', () => {
  it('is a stable SHA-256 hex digest of the booking request', () => {
    const fingerprint = fingerprintBookingRequest('event-1', 2);
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprintBookingRequest('event-1', 2)).toBe(fingerprint);
  });

  it('changes when the event or the ticket count changes', () => {
    const fingerprint = fingerprintBookingRequest('event-1', 2);
    expect(fingerprintBookingRequest('event-1', 3)).not.toBe(fingerprint);
    expect(fingerprintBookingRequest('event-2', 2)).not.toBe(fingerprint);
  });
});

describe('IdempotencyKeyMismatchError', () => {
  it('is a 422 with its own error code', () => {
    const error = new IdempotencyKeyMismatchError();
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(422);
    expect(error.code).toBe('IDEMPOTENCY_KEY_MISMATCH');
  });
});
