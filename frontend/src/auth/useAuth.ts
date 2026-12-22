import { createContext, use } from 'react';
import type { LoginInput, RegisterInput } from '../api/auth';
import type { AuthUser } from '../api/types';
import type { EndReason } from './sessionStore';

export interface AuthContextValue {
  user: AuthUser | null;
  /** Why the previous session ended, until the next login. */
  endReason: EndReason | null;
  login(input: LoginInput): Promise<void>;
  register(input: RegisterInput): Promise<void>;
  /** Ends the session locally at once and revokes the token on the server in the background. */
  logout(): void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = use(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
