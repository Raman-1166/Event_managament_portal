import { AxiosError, isAxiosError } from 'axios';

export interface ApiErrorDetail {
  path: string;
  message: string;
}

const MESSAGES = {
  network: 'We couldn’t reach the server. Check your connection and try again.',
  timeout: 'The server took too long to respond. Please try again.',
  server: 'Something went wrong on our side. Please try again in a moment.',
} as const;

/** Every failed API call rejects with this (aborted requests excepted). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ApiErrorDetail[];

  constructor(status: number, code: string, message: string, details: ApiErrorDetail[] = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /**
   * True when the request may have been processed even though we got no clear answer (network failure,
   * timeout, 5xx). Retrying such a booking must reuse its Idempotency-Key.
   */
  get outcomeUnknown(): boolean {
    return this.status === 0 || this.status >= 500;
  }

  /** First message per field, from the backend's `details` ({ path, message }). */
  fieldErrors(): Record<string, string> {
    const fields: Record<string, string> = {};
    for (const { path, message } of this.details) {
      if (path && !(path in fields)) fields[path] = message;
    }
    return fields;
  }
}

interface Envelope {
  code: string;
  message: string;
  details: ApiErrorDetail[];
}

function readEnvelope(data: unknown): Envelope | null {
  if (typeof data !== 'object' || data === null || !('error' in data)) return null;
  const error = (data as { error: unknown }).error;
  if (typeof error !== 'object' || error === null) return null;
  const { code, message, details } = error as Record<string, unknown>;
  if (typeof code !== 'string' || typeof message !== 'string') return null;
  const safeDetails = Array.isArray(details)
    ? details.filter(
        (d): d is ApiErrorDetail =>
          typeof d === 'object' &&
          d !== null &&
          typeof d.path === 'string' &&
          typeof d.message === 'string',
      )
    : [];
  return { code, message, details: safeDetails };
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (isAxiosError(error)) {
    if (error.response) {
      const { status, data } = error.response;
      const envelope = readEnvelope(data);
      if (status >= 500) {
        return new ApiError(
          status,
          envelope?.code ?? `HTTP_${status}`,
          MESSAGES.server,
          envelope?.details,
        );
      }
      if (envelope) return new ApiError(status, envelope.code, envelope.message, envelope.details);
      return new ApiError(status, `HTTP_${status}`, `The request failed (HTTP ${status}).`);
    }
    if (error.code === AxiosError.ECONNABORTED || error.code === AxiosError.ETIMEDOUT) {
      return new ApiError(0, 'TIMEOUT', MESSAGES.timeout);
    }
    return new ApiError(0, 'NETWORK_ERROR', MESSAGES.network);
  }
  return new ApiError(0, 'UNKNOWN', error instanceof Error ? error.message : 'Unexpected error.');
}
