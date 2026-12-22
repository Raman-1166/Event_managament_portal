import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/errors/AppError';
import { IF_MATCH_HEADER, parseIfMatch } from '../../src/utils/ifMatch';

describe('parseIfMatch', () => {
  it('the header name', () => {
    expect(IF_MATCH_HEADER).toBe('If-Match');
  });

  it('absent, empty or * = no precondition (old clients keep working)', () => {
    expect(parseIfMatch(undefined)).toBeUndefined();
    expect(parseIfMatch('')).toBeUndefined();
    expect(parseIfMatch('  ')).toBeUndefined();
    expect(parseIfMatch('*')).toBeUndefined();
  });

  it('the event version, quoted (an entity-tag) or bare, surrounding spaces ignored', () => {
    expect(parseIfMatch('"3"')).toBe(3);
    expect(parseIfMatch('3')).toBe(3);
    expect(parseIfMatch(' "12" ')).toBe(12);
    expect(parseIfMatch('"0"')).toBe(0); // never matches (versions start at 1) -> 412 later, not 400
  });

  it.each([
    ['W/"3"', 'weak tags never match an If-Match'],
    ['"3", "4"', 'one version only'],
    ['abc', 'not a number'],
    ['"3', 'unbalanced quote'],
    ['-1', 'negative'],
    ['1.5', 'fraction'],
    ['"99999999999999999999"', 'beyond a safe integer'],
  ])('%s -> 400 (%s)', (value) => {
    expect(() => parseIfMatch(value)).toThrow(ValidationError);
    try {
      parseIfMatch(value);
    } catch (error) {
      expect((error as Error).message).toContain('If-Match');
    }
  });
});
