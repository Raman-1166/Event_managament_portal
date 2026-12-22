import axios, { AxiosHeaders, isAxiosError, isCancel } from 'axios';
import { sessionStore } from '../auth/sessionStore';
import { config } from '../config';
import { toApiError } from './errors';

/** The one axios instance: relative base URL (same origin), Bearer token, normalised errors. */
export const http = axios.create({
  baseURL: config.apiBaseUrl,
  timeout: config.requestTimeoutMs,
  headers: { Accept: 'application/json' },
});

const bearer = (token: string) => `Bearer ${token}`;

http.interceptors.request.use((request) => {
  const token = sessionStore.getToken();
  // An explicit Authorization header wins (logout sends the token it is revoking).
  if (token && !request.headers.has('Authorization')) {
    request.headers.set('Authorization', bearer(token));
  }
  return request;
});

http.interceptors.response.use(undefined, (error: unknown) => {
  if (isCancel(error)) return Promise.reject(error);
  const apiError = toApiError(error);

  if (apiError.status === 401 && isAxiosError(error)) {
    // Only the CURRENT token's 401 ends the session: a late answer to a request sent with an older
    // token (before a re-login) or a failed login (no token at all) must not log anyone out.
    const sent = AxiosHeaders.from(error.config?.headers ?? {}).get('Authorization');
    const current = sessionStore.getToken();
    if (current && sent === bearer(current)) sessionStore.end('expired');
  }

  return Promise.reject(apiError);
});
