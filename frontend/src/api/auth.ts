import { http } from './http';
import type { AuthResponse } from './types';

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput extends LoginInput {
  name: string;
}

export async function login(input: LoginInput): Promise<AuthResponse> {
  const response = await http.post<AuthResponse>('/auth/login', input);
  return response.data;
}

export async function register(input: RegisterInput): Promise<AuthResponse> {
  const response = await http.post<AuthResponse>('/auth/register', input);
  return response.data;
}

/** Revokes `token` on the server. The token is passed in because the local session is cleared first. */
export async function logout(token: string): Promise<void> {
  await http.post('/auth/logout', undefined, { headers: { Authorization: `Bearer ${token}` } });
}
