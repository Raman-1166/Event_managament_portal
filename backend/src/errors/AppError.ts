export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * [P4] Machine-readable codes for every 409, so clients can branch on `error.code` instead of parsing
 * messages. The messages themselves did not change. Generic CONFLICT stays for anything not listed here.
 */
export const CONFLICT_CODES = [
  'EVENT_CODE_TAKEN',
  'CAPACITY_BELOW_BOOKED',
  'EVENT_HAS_BOOKINGS',
  'EVENT_HAS_BOOKED_SEATS',
  'EVENT_COMPLETED',
  'INVALID_STATUS_TRANSITION',
  'CONCURRENT_UPDATE',
  'OWNER_ROLE_INVALID',
  'USER_OWNS_EVENTS',
  'LAST_ADMIN',
  'EMAIL_TAKEN',
  'BOOKING_ALREADY_CANCELLED',
] as const;
export type ConflictCode = (typeof CONFLICT_CODES)[number];

/** [P4] Specific 403 codes (requireRole's generic refusal stays FORBIDDEN). */
export const FORBIDDEN_CODES = ['NOT_EVENT_OWNER', 'CANNOT_CHANGE_OWN_ROLE'] as const;
export type ForbiddenCode = (typeof FORBIDDEN_CODES)[number];

export class ValidationError extends AppError {
  constructor(message = 'Validation failed') {
    super(400, 'VALIDATION_ERROR', message);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super(401, 'UNAUTHORIZED', message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have permission to perform this action', code: ForbiddenCode | 'FORBIDDEN' = 'FORBIDDEN') {
    super(403, code, message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(404, 'NOT_FOUND', message);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource conflict', code: ConflictCode | 'CONFLICT' = 'CONFLICT') {
    super(409, code, message);
  }
}

/** [P4] If-Match did not match the resource's current version (optimistic concurrency). */
export class PreconditionFailedError extends AppError {
  constructor(message = 'The resource was changed by someone else; reload it and try again') {
    super(412, 'VERSION_MISMATCH', message);
  }
}
