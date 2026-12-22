import { afterEach, describe, expect, it } from 'vitest';
import { getEnv } from '../../src/config/env';

const saved = { NODE_ENV: process.env.NODE_ENV, CANCELLATION_CUTOFF_HOURS: process.env.CANCELLATION_CUTOFF_HOURS };

function setCutoff(value: string | undefined): void {
  process.env.NODE_ENV = 'test';
  if (value === undefined) delete process.env.CANCELLATION_CUTOFF_HOURS;
  else process.env.CANCELLATION_CUTOFF_HOURS = value;
}

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('getEnv() — CANCELLATION_CUTOFF_HOURS', () => {
  it('defaults to 24 when unset or empty', () => {
    setCutoff(undefined);
    expect(getEnv().cancellationCutoffHours).toBe(24);
    setCutoff('  ');
    expect(getEnv().cancellationCutoffHours).toBe(24);
  });

  it.each([
    ['0', 0],
    ['48', 48],
    ['720', 720],
  ])('accepts %s', (raw, hours) => {
    setCutoff(raw);
    expect(getEnv().cancellationCutoffHours).toBe(hours);
  });

  it.each(['-1', '1.5', 'abc', '721', '24h'])('refuses to start with %s', (raw) => {
    setCutoff(raw);
    expect(() => getEnv()).toThrow(/CANCELLATION_CUTOFF_HOURS must be a whole number between 0 and 720/);
  });
});
