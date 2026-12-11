import type { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { ForbiddenError, UnauthorizedError } from '../errors/AppError';
import { ROLES, type AuthenticatedUser, type Role } from '../types/domain';

interface JwtPayload {
  sub?: unknown;
  email?: unknown;
  role?: unknown;
}

function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

function extractBearerToken(authHeader: string | undefined): string {
  if (!authHeader) {
    throw new UnauthorizedError('Missing Authorization header');
  }
  const [scheme, token, ...rest] = authHeader.trim().split(/\s+/);
  if (scheme !== 'Bearer' || !token || rest.length > 0) {
    throw new UnauthorizedError('Invalid Authorization header format');
  }
  return token;
}

function verifyAuthToken(token: string, jwtSecret: string): AuthenticatedUser {
  const decoded = jwt.verify(token, jwtSecret) as JwtPayload;
  if (
    typeof decoded.sub !== 'string' ||
    typeof decoded.email !== 'string' ||
    !isRole(decoded.role)
  ) {
    throw new UnauthorizedError('Invalid token payload');
  }

  return {
    id: decoded.sub,
    email: decoded.email,
    role: decoded.role,
  };
}

export function createAuthenticateMiddleware(jwtSecret: string): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      req.user = verifyAuthToken(token, jwtSecret);
      next();
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        next(err);
        return;
      }
      next(new UnauthorizedError('Invalid or expired token'));
    }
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
