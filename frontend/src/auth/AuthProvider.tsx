import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import * as authApi from '../api/auth';
import { sessionStore as defaultStore, type SessionStore } from './sessionStore';
import { AuthContext, type AuthContextValue } from './useAuth';

const MAX_TIMEOUT_MS = 2_147_483_647; // setTimeout's limit (~24.8 days)

export function AuthProvider({
  children,
  store = defaultStore,
}: {
  children: ReactNode;
  store?: SessionStore;
}) {
  const { session, endReason } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );

  // Log out when the token expires while the app is open (the server would answer 401 anyway).
  useEffect(() => {
    if (!session?.expiresAt) return;
    const delay = Math.min(Math.max(session.expiresAt - Date.now(), 0), MAX_TIMEOUT_MS);
    const timer = window.setTimeout(() => {
      if (store.getToken() === session.token) store.end('expired');
    }, delay);
    return () => window.clearTimeout(timer);
  }, [session, store]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      endReason,
      async login(input) {
        const { token, user } = await authApi.login(input);
        store.start(token, user);
      },
      async register(input) {
        const { token, user } = await authApi.register(input);
        store.start(token, user);
      },
      logout() {
        const token = store.getToken();
        store.end('logout');
        if (token) {
          // Best effort: the token may already be expired or revoked.
          authApi.logout(token).catch(() => undefined);
        }
      },
    }),
    [session, endReason, store],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}
