import dotenv from 'dotenv';
import { DEFAULT_CANCELLATION_CUTOFF_HOURS, MAX_CANCELLATION_CUTOFF_HOURS } from './bookingRules';

dotenv.config();

export interface AppEnv {
  nodeEnv: string;
  port: number;
  jwtSecret: string;
  jwtExpiresIn: string;
  corsOrigin: string;
  /** Reverse-proxy hops to trust for req.ip (0 = none). Required for per-IP rate limiting on PaaS. */
  trustProxyHops: number;
  /** Bookings can be cancelled until this many hours before the event starts (0 = until the start). */
  cancellationCutoffHours: number;
}

/** Local-only fallback. Accepted ONLY when NODE_ENV is explicitly 'development' or 'test'. */
export const DEV_FALLBACK_JWT_SECRET = 'dev-secret-change-me';
const MIN_PRODUCTION_SECRET_LENGTH = 32;
const PLACEHOLDER_SECRETS = new Set([
  DEV_FALLBACK_JWT_SECRET,
  'change-me',
  'changeme',
  'secret',
  'your-secret',
  'your_jwt_secret',
]);

function resolveJwtSecret(raw: string | undefined, nodeEnv: string): string {
  const secret = raw?.trim();
  const isLocal = nodeEnv === 'development' || nodeEnv === 'test';

  if (!secret) {
    if (isLocal) return DEV_FALLBACK_JWT_SECRET;
    throw new Error(
      'JWT_SECRET is required. Set it in .env (or set NODE_ENV=development to use the local-only fallback).',
    );
  }
  if (
    nodeEnv === 'production' &&
    (secret.length < MIN_PRODUCTION_SECRET_LENGTH || PLACEHOLDER_SECRETS.has(secret))
  ) {
    throw new Error(
      `JWT_SECRET must be a random value of at least ${MIN_PRODUCTION_SECRET_LENGTH} characters in production.`,
    );
  }
  return secret;
}

/** jsonwebtoken reads a unit-less STRING as milliseconds ("3600" = 3.6 s). Env vars are always strings. */
function normaliseExpiresIn(raw: string | undefined): string {
  const value = raw?.trim() || '1d';
  return /^\d+$/.test(value) ? `${value}s` : value;
}

function parsePort(raw: string | undefined): number {
  const port = Number(raw?.trim() || 4000); // unset or empty -> 4000 (as before)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be an integer between 1 and 65535 (got "${raw}")`);
  }
  return port;
}

function parseTrustProxyHops(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return process.env.VERCEL === '1' ? 1 : 0;
  const hops = Number(raw);
  if (!Number.isInteger(hops) || hops < 0) {
    throw new Error('TRUST_PROXY must be a non-negative integer (number of proxy hops)');
  }
  return hops;
}

function parseCancellationCutoffHours(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_CANCELLATION_CUTOFF_HOURS;
  const hours = Number(raw);
  if (!Number.isInteger(hours) || hours < 0 || hours > MAX_CANCELLATION_CUTOFF_HOURS) {
    throw new Error(
      `CANCELLATION_CUTOFF_HOURS must be a whole number between 0 and ${MAX_CANCELLATION_CUTOFF_HOURS} (got "${raw}")`,
    );
  }
  return hours;
}

function resolveCorsOrigin(): string {
  if (process.env.CORS_ORIGIN?.trim()) return process.env.CORS_ORIGIN.trim();
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercelHost) return `https://${vercelHost}`;
  return 'http://localhost:5173';
}

export function getEnv(): AppEnv {
  const nodeEnv = process.env.NODE_ENV ?? '';
  return {
    nodeEnv,
    port: parsePort(process.env.PORT),
    jwtSecret: resolveJwtSecret(process.env.JWT_SECRET, nodeEnv),
    jwtExpiresIn: normaliseExpiresIn(process.env.JWT_EXPIRES_IN),
    corsOrigin: resolveCorsOrigin(),
    trustProxyHops: parseTrustProxyHops(process.env.TRUST_PROXY),
    cancellationCutoffHours: parseCancellationCutoffHours(process.env.CANCELLATION_CUTOFF_HOURS),
  };
}
