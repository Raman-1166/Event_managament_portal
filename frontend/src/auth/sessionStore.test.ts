import { describe, expect, it, vi } from 'vitest';
import { makeToken, makeUser } from '../test/fixtures';
import { createSessionStore, decodeTokenExpiry } from './sessionStore';

const KEY = 'test.session';

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

describe('decodeTokenExpiry', () => {
  it('reads exp (seconds) as epoch milliseconds', () => {
    const token = makeToken(makeUser(), { expiresInSeconds: 60 });
    const exp = decodeTokenExpiry(token);
    expect(exp).not.toBeNull();
    expect(Math.abs((exp as number) - (Date.now() + 60_000))).toBeLessThan(2000);
  });

  it('returns null for tokens it cannot read', () => {
    expect(decodeTokenExpiry('not-a-jwt')).toBeNull();
    expect(decodeTokenExpiry('a.%%%.c')).toBeNull();
    expect(decodeTokenExpiry(`a.${btoa('{"sub":"x"}')}.c`)).toBeNull();
  });
});

describe('createSessionStore', () => {
  it('starts a session, persists it and notifies subscribers', () => {
    const storage = memoryStorage();
    const store = createSessionStore({ storage, key: KEY, win: null });
    const listener = vi.fn();
    store.subscribe(listener);

    const user = makeUser();
    const token = makeToken(user);
    store.start(token, user);

    expect(store.getToken()).toBe(token);
    expect(store.getSnapshot().session?.user).toEqual(user);
    expect(JSON.parse(storage.getItem(KEY) as string)).toEqual({ token, user });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps the snapshot object stable between changes (useSyncExternalStore requirement)', () => {
    const store = createSessionStore({ storage: memoryStorage(), key: KEY, win: null });
    expect(store.getSnapshot()).toBe(store.getSnapshot());
  });

  it('restores a saved session', () => {
    const user = makeUser();
    const token = makeToken(user);
    const store = createSessionStore({
      storage: memoryStorage({ [KEY]: JSON.stringify({ token, user }) }),
      key: KEY,
      win: null,
    });
    expect(store.getSnapshot().session).toMatchObject({ token, user });
  });

  it('drops corrupted or foreign data instead of crashing', () => {
    for (const raw of [
      '{oops',
      '"text"',
      JSON.stringify({ token: 1 }),
      JSON.stringify({ token: 'x', user: { id: 1 } }),
    ]) {
      const storage = memoryStorage({ [KEY]: raw });
      const store = createSessionStore({ storage, key: KEY, win: null });
      expect(store.getSnapshot().session).toBeNull();
      expect(storage.getItem(KEY)).toBeNull();
    }
  });

  it('does not restore an expired token, and remembers why', () => {
    const user = makeUser();
    const token = makeToken(user, { expiresInSeconds: -10 });
    const storage = memoryStorage({ [KEY]: JSON.stringify({ token, user }) });
    const store = createSessionStore({ storage, key: KEY, win: null });
    expect(store.getSnapshot()).toEqual({ session: null, endReason: 'expired' });
    expect(storage.getItem(KEY)).toBeNull();
  });

  it('ends a session with a reason; a new session clears the reason', () => {
    const storage = memoryStorage();
    const store = createSessionStore({ storage, key: KEY, win: null });
    const user = makeUser();
    store.start(makeToken(user), user);

    store.end('expired');
    expect(store.getSnapshot()).toEqual({ session: null, endReason: 'expired' });
    expect(storage.getItem(KEY)).toBeNull();

    store.start(makeToken(user), user);
    expect(store.getSnapshot().endReason).toBeNull();
  });

  it('follows logins and logouts made in other tabs', () => {
    const storage = memoryStorage();
    const store = createSessionStore({ storage, key: KEY, win: window });
    const user = makeUser();
    const token = makeToken(user);

    storage.setItem(KEY, JSON.stringify({ token, user }));
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: storage.getItem(KEY) }));
    expect(store.getToken()).toBe(token);

    storage.removeItem(KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: null }));
    expect(store.getSnapshot()).toEqual({ session: null, endReason: 'logout' });
    store.dispose();
  });

  it('keeps working in memory when storage throws (e.g. blocked storage)', () => {
    const throwing = memoryStorage();
    throwing.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    const store = createSessionStore({ storage: throwing, key: KEY, win: null });
    const user = makeUser();
    store.start(makeToken(user), user);
    expect(store.getSnapshot().session?.user).toEqual(user);
  });

  it('restores an ORGANIZER session across reloads', () => {
    const organizer = makeUser({ role: 'ORGANIZER' });
    const token = makeToken(organizer);
    const store = createSessionStore({
      storage: memoryStorage({ [KEY]: JSON.stringify({ token, user: organizer }) }),
      key: KEY,
      win: null,
    });
    expect(store.getSnapshot().session).toMatchObject({ token, user: organizer });
  });
});
