import { ValidationError } from '../errors/AppError';

export function getRouteParam(value: string | string[] | undefined, name: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ValidationError(`${name} parameter is required`);
  }
  return value.trim();
}
