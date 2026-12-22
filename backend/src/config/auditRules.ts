// Phase 4: what the audit trail records. Management actions only (bookings and logins are not logged).

export const AUDIT_ACTIONS = [
  'EVENT_CREATED',
  'EVENT_UPDATED',
  'EVENT_STATUS_CHANGED',
  'EVENT_SEATS_ADDED',
  'EVENT_DELETED',
  'EVENT_OWNER_CHANGED',
  'USER_ROLE_CHANGED',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITY_TYPES = ['EVENT', 'USER'] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

/**
 * Event columns kept in the trail: the full set for create (after) and delete (before), only the changed ones
 * for every other action. version/updatedAt/createdAt are bookkeeping, not business data.
 */
export const EVENT_AUDIT_FIELDS = [
  'code',
  'name',
  'venue',
  'category',
  'dateTime',
  'ticketPrice',
  'currency',
  'totalSeats',
  'seatsAvailable',
  'description',
  'imageUrl',
  'status',
  'ownerId',
] as const;
export type EventAuditField = (typeof EVENT_AUDIT_FIELDS)[number];

/** A JSON-safe snapshot value (dates become ISO strings). */
export type AuditValue = string | number | boolean | null;
export type AuditSnapshot = Record<string, AuditValue>;

function toAuditValue(value: unknown): AuditValue {
  if (value instanceof Date) return value.toISOString();
  if (value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  return JSON.stringify(value);
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return a === b;
}

/** Every listed field of a row. */
export function snapshotOf<T extends object>(row: T, fields: readonly (keyof T & string)[]): AuditSnapshot {
  const snapshot: AuditSnapshot = {};
  for (const field of fields) snapshot[field] = toAuditValue(row[field]);
  return snapshot;
}

/** Only the listed fields whose value differs, as { before, after }. Both empty = nothing changed. */
export function diffOf<T extends object>(
  before: T,
  after: T,
  fields: readonly (keyof T & string)[],
): { before: AuditSnapshot; after: AuditSnapshot } {
  const diff = { before: {} as AuditSnapshot, after: {} as AuditSnapshot };
  for (const field of fields) {
    if (!sameValue(before[field], after[field])) {
      diff.before[field] = toAuditValue(before[field]);
      diff.after[field] = toAuditValue(after[field]);
    }
  }
  return diff;
}
