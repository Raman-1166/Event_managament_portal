import type { Request } from 'express';
import { UnauthorizedError, ValidationError } from '../errors/AppError';
import type { AuthenticatedUser } from '../types/domain';

export function getRouteParam(value: string | string[] | undefined, name: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ValidationError(`${name} parameter is required`);
  }
  return value.trim();
}

export function requireAuthenticatedUser(req: Request): AuthenticatedUser {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required');
  }
  return req.user;
}
