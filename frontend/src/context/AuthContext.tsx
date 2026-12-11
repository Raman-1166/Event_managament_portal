import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { authApi, type LoginPayload, type RegisterPayload } from '../api/authApi';
import {
  clearStoredAuth,
  getStoredToken,
  getStoredUserJson,
  setStoredAuth,
  setUnauthorizedHandler,
} from '../api/client';
import type { User } from '../types/api';
import { AuthContext } from './authContextValue';
import { useToast } from './useToast';

function readInitialAuth(): { token: string | null; user: User | null } {
  const token = getStoredToken();
  const userJson = getStoredUserJson();
  if (!token || !userJson) {
    clearStoredAuth();
    return { token: null, user: null };
  }
  try {
    const parsed = JSON.parse(userJson) as User;
    if (!parsed?.id || !parsed?.email || !parsed?.role) {
      clearStoredAuth();
      return { token: null, user: null };
    }
    return { token, user: parsed };
  } catch {
    clearStoredAuth();
    return { token: null, user: null };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const initial = readInitialAuth();
  const [token, setToken] = useState<string | null>(initial.token);
  const [user, setUser] = useState<User | null>(initial.user);
  const { showToast } = useToast();

  const logout = useCallback(() => {
    clearStoredAuth();
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      logout();
      showToast('Your session expired. Please log in again.', 'error');
    });
    return () => setUnauthorizedHandler(null);
  }, [logout, showToast]);

  const login = useCallback(async (payload: LoginPayload): Promise<User> => {
    const response = await authApi.login(payload);
    setStoredAuth(response.token, JSON.stringify(response.user));
    setToken(response.token);
    setUser(response.user);
    return response.user;
  }, []);

  const register = useCallback(async (payload: RegisterPayload): Promise<User> => {
    const response = await authApi.register(payload);
    setStoredAuth(response.token, JSON.stringify(response.user));
    setToken(response.token);
    setUser(response.user);
    return response.user;
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: Boolean(token && user),
        isAdmin: user?.role === 'ADMIN',
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
