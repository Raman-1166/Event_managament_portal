import type { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { ForbiddenError, UnauthorizedError } from '../errors/AppError';
import { ROLES, type AuthenticatedUser, type Role } from '../types/domain';

interface JwtPayload {
  sub?: unknown;
  email?: unknown;
  role?: unknown;
  exp?: unknown;
}

/** Must match the algorithm used by jwt.sign() in authService (jsonwebtoken's default is HS256). */
const JWT_ALGORITHMS: jwt.Algorithm[] = ['HS256'];

export interface AuthenticateOptions {
  /**
   * Loads the current user for the token's `sub`. When provided, deleted users get 401 and role
   * changes apply immediately instead of when the token expires.
   */
  resolveUser?: (userId: string) => Promise<AuthenticatedUser | null>;
  /** Server-side logout: return true for tokens that were revoked (checked before resolveUser). */
  isTokenRevoked?: (token: string) => Promise<boolean>;
}

/** The raw token of the current request, kept for handlers that need it (logout). */
export interface VerifiedToken {
  token: string;
  /** From the `exp` claim; null when the token was signed without an expiry. */
  expiresAt: Date | null;
}

const VERIFIED_TOKEN_KEY = 'verifiedToken';

/** Only valid after `authenticate` ran for this request. */
export function getVerifiedToken(res: Response): VerifiedToken {
  const value = res.locals[VERIFIED_TOKEN_KEY] as VerifiedToken | undefined;
  if (!value) {
    throw new UnauthorizedError('Authentication required');
  }
  return value;
}

function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

function extractBearerToken(authHeader: string | undefined): string {
  if (!authHeader) {
    throw new UnauthorizedError('Missing Authorization header');
  }
  const [scheme, token, ...rest] = authHeader.trim().split(/\s+/);
  // RFC 7235: the auth scheme is case-insensitive.
  if (scheme?.toLowerCase() !== 'bearer' || !token || rest.length > 0) {
    throw new UnauthorizedError('Invalid Authorization header format');
  }
  return token;
}

function verifyAuthToken(token: string, jwtSecret: string): { claims: AuthenticatedUser; expiresAt: Date | null } {
  const decoded = jwt.verify(token, jwtSecret, { algorithms: JWT_ALGORITHMS });
  if (typeof decoded === 'string') {
    throw new UnauthorizedError('Invalid token payload');
  }
  const { sub, email, role, exp } = decoded as JwtPayload;
  if (typeof sub !== 'string' || typeof email !== 'string' || !isRole(role)) {
    throw new UnauthorizedError('Invalid token payload');
  }
  return { claims: { id: sub, email, role }, expiresAt: typeof exp === 'number' ? new Date(exp * 1000) : null };
}

export function createAuthenticateMiddleware(
  jwtSecret: string,
  options: AuthenticateOptions = {},
): RequestHandler {
  const { resolveUser, isTokenRevoked } = options;

  return (req: Request, res: Response, next: NextFunction): void => {
    let token: string;
    let verified: ReturnType<typeof verifyAuthToken>;
    try {
      token = extractBearerToken(req.headers.authorization);
      verified = verifyAuthToken(token, jwtSecret);
    } catch (err) {
      next(err instanceof UnauthorizedError ? err : new UnauthorizedError('Invalid or expired token'));
      return;
    }

    const accept = (user: AuthenticatedUser): void => {
      req.user = user;
      res.locals[VERIFIED_TOKEN_KEY] = { token, expiresAt: verified.expiresAt } satisfies VerifiedToken;
      next();
    };

    if (!resolveUser && !isTokenRevoked) {
      accept(verified.claims); // no async hooks: same synchronous path as before
      return;
    }

    const loadUser = async (): Promise<AuthenticatedUser> => {
      if (isTokenRevoked && (await isTokenRevoked(token))) {
        throw new UnauthorizedError('Token has been revoked');
      }
      if (!resolveUser) {
        return verified.claims;
      }
      const user = await resolveUser(verified.claims.id);
      if (!user) {
        throw new UnauthorizedError('User no longer exists');
      }
      return user; // role/email from the database, not from a possibly stale token
    };

    loadUser().then(accept, (err: unknown) => next(err));
  };
}

export function requireRole(...allowedRoles: Role[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(new ForbiddenError('Insufficient permissions'));
      return;
    }

    next();
  };
}
