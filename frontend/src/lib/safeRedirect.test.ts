import { describe, expect, it } from 'vitest';
import { safeRedirectPath } from './safeRedirect';

describe('safeRedirectPath (?next= after login must never leave the app)', () => {
  it('keeps in-app paths with their query and hash', () => {
    expect(safeRedirectPath('/events/abc')).toBe('/events/abc');
    expect(safeRedirectPath('/bookings?x=1#b1')).toBe('/bookings?x=1#b1');
    expect(safeRedirectPath('/?q=jazz&page=2')).toBe('/?q=jazz&page=2');
  });

  it('rejects other origins and tricks that browsers treat as other origins', () => {
    for (const value of [
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '\\\\evil.example',
      '/%2F%2Fevil.example',
      'javascript:alert(1)',
      ' /events',
      'events/abc',
    ]) {
      expect(safeRedirectPath(value), value).toBe('/');
    }
  });

  it('does not loop back to the auth pages', () => {
    expect(safeRedirectPath('/login')).toBe('/');
    expect(safeRedirectPath('/register?next=/x')).toBe('/');
  });

  it('defaults to home', () => {
    expect(safeRedirectPath(null)).toBe('/');
    expect(safeRedirectPath('')).toBe('/');
  });
});
