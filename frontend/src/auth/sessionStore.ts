import type { AuthUser } from '../api/types';

export interface Session {
  token: string;
  user: AuthUser;
  /** From the JWT `exp` claim (epoch ms); null when the token has none or cannot be read. */
  expiresAt: number | null;
}

/** Why the last session ended: decides whether login shows "session expired" and keeps ?next=. */
export type EndReason = 'logout' | 'expired';

export interface SessionSnapshot {
  session: Session | null;
  endReason: EndReason | null;
}

export interface SessionStore {
  /** Stable object between changes (useSyncExternalStore requirement). */
  getSnapshot(): SessionSnapshot;
  getToken(): string | null;
  subscribe(listener: () => void): () => void;
  start(token: string, user: AuthUser): void;
  end(reason: EndReason): void;
  /** Forget the session and the end reason (tests, and nothing else). */
  reset(): void;
  dispose(): void;
}

export const SESSION_STORAGE_KEY = 'marquee.session';

/** Reads `exp` for UX only (auto-logout); the server is what verifies tokens. */
export function decodeTokenExpiry(token: string): number | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
    const { exp } = JSON.parse(json) as { exp?: unknown };
    return typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : null;
  } catch {
    return null;
  }
}

function isAuthUser(value: unknown): value is AuthUser {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    typeof v.email === 'string' &&
    (v.role === 'USER' || v.role === 'ORGANIZER' || v.role === 'ADMIN')
  );
}

function parseStored(raw: string): { token: string; user: AuthUser } | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const { token, user } = value as Record<string, unknown>;
    return typeof token === 'string' && token.length > 0 && isAuthUser(user)
      ? { token, user }
      : null;
  } catch {
    return null;
  }
}

function defaultStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null; // storage blocked (privacy settings): sessions then live in memory only
  }
}

interface SessionStoreOptions {
  storage?: Storage | null;
  key?: string;
  now?: () => number;
  /** Window whose `storage` events keep tabs in sync; null = no cross-tab sync. */
  win?: Window | null;
}

/**
 * Holds the login (JWT + user), persists it to localStorage and keeps tabs in sync.
 * ⚠️ localStorage is readable by any script on the page (XSS); roadmap P5 moves to short-lived
 * tokens with refresh rotation.
 */
export function createSessionStore({
  storage = defaultStorage(),
  key = SESSION_STORAGE_KEY,
  now = Date.now,
  win = typeof window === 'undefined' ? null : window,
}: SessionStoreOptions = {}): SessionStore {
  const listeners = new Set<() => void>();

  const write = (value: string | null) => {
    try {
      if (value === null) storage?.removeItem(key);
      else storage?.setItem(key, value);
    } catch {
      // Quota or privacy errors: keep going in memory.
    }
  };

  function readStored(): { session: Session | null; expired: boolean } {
    let raw: string | null;
    try {
      raw = storage?.getItem(key) ?? null;
    } catch {
      return { session: null, expired: false };
    }
    if (raw === null) return { session: null, expired: false };
    const stored = parseStored(raw);
    if (!stored) {
      write(null);
      return { session: null, expired: false };
    }
    const expiresAt = decodeTokenExpiry(stored.token);
    if (expiresAt !== null && expiresAt <= now()) {
      write(null);
      return { session: null, expired: true };
    }
    return { session: { ...stored, expiresAt }, expired: false };
  }

  const initial = readStored();
  let snapshot: SessionSnapshot = {
    session: initial.session,
    endReason: initial.expired ? 'expired' : null,
  };

  const set = (next: SessionSnapshot) => {
    snapshot = next;
    for (const listener of listeners) listener();
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key !== key && event.key !== null) return; // null = another tab cleared all storage
    const { session, expired } = readStored();
    if (session) {
      if (session.token !== snapshot.session?.token) set({ session, endReason: null });
    } else if (snapshot.session) {
      set({ session: null, endReason: expired ? 'expired' : 'logout' });
    }
  };
  win?.addEventListener('storage', onStorage);

  return {
    getSnapshot: () => snapshot,
    getToken: () => snapshot.session?.token ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start(token, user) {
      write(JSON.stringify({ token, user }));
      set({ session: { token, user, expiresAt: decodeTokenExpiry(token) }, endReason: null });
    },
    end(reason) {
      write(null);
      set({ session: null, endReason: reason });
    },
    reset() {
      write(null);
      set({ session: null, endReason: null });
    },
    dispose() {
      win?.removeEventListener('storage', onStorage);
      listeners.clear();
    },
  };
}

export const sessionStore = createSessionStore();
