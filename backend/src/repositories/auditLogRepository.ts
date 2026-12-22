import { Prisma, type PrismaClient } from '@prisma/client';
import type { AuditAction, AuditEntityType, AuditSnapshot } from '../config/auditRules';
import type { AuthenticatedUser } from '../types/domain';
import { toSkipTake, type Page, type PageRequest } from '../utils/pagination';

/** Who did it and when (the service's clock). Passed to every repository write that should be audited. */
export interface AuditContext {
  actor: AuthenticatedUser;
  at: Date;
}

export interface AuditEntryInput {
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  /** Snapshot for humans: the event code / the user's email at the time. */
  entityLabel: string;
  /** Event owner at the time (the previous owner for an owner change); null for user entries. */
  eventOwnerId: string | null;
  before: AuditSnapshot | null;
  after: AuditSnapshot | null;
}

/**
 * Writes one entry with the SAME transaction client as the change it describes: either both are committed
 * or neither (no change without its entry, no entry for a change that was rolled back).
 */
export async function writeAuditEntry(
  tx: Prisma.TransactionClient,
  context: AuditContext,
  entry: AuditEntryInput,
): Promise<void> {
  await tx.auditLog.create({
    data: {
      createdAt: context.at,
      actorId: context.actor.id,
      actorEmail: context.actor.email,
      actorRole: context.actor.role,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      entityLabel: entry.entityLabel,
      eventOwnerId: entry.eventOwnerId,
      before: entry.before ?? Prisma.DbNull,
      after: entry.after ?? Prisma.DbNull,
    },
  });
}

export interface AuditLogEntry {
  id: number;
  createdAt: Date;
  action: string;
  entityType: string;
  entityId: string;
  entityLabel: string;
  eventOwnerId: string | null;
  actor: { id: string; email: string; role: string };
  before: Prisma.JsonValue | null;
  after: Prisma.JsonValue | null;
}

export interface AuditLogFilters {
  action?: AuditAction;
  entityType?: AuditEntityType;
  entityId?: string;
  actorId?: string;
  /** Inclusive bounds on createdAt. */
  from?: Date;
  to?: Date;
}

export interface AuditLogScope {
  /**
   * Restricts the result to what this organizer may read: entries of events they own NOW (their whole
   * history, including before a handover) and entries written while an event was theirs (eventOwnerId),
   * e.g. the deletion of their event or its handover to someone else. Never user/role entries.
   */
  organizerId?: string;
}

export interface AuditLogRepository {
  list(filters: AuditLogFilters, page: PageRequest, scope?: AuditLogScope): Promise<Page<AuditLogEntry>>;
}

type AuditLogRow = Prisma.AuditLogGetPayload<object>;

function toEntry(row: AuditLogRow): AuditLogEntry {
  return {
    id: row.id,
    createdAt: row.createdAt,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    entityLabel: row.entityLabel,
    eventOwnerId: row.eventOwnerId,
    actor: { id: row.actorId, email: row.actorEmail, role: row.actorRole },
    before: row.before,
    after: row.after,
  };
}

export class PrismaAuditLogRepository implements AuditLogRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(filters: AuditLogFilters, page: PageRequest, scope: AuditLogScope = {}): Promise<Page<AuditLogEntry>> {
    const conditions: Prisma.AuditLogWhereInput[] = [];
    if (filters.action) conditions.push({ action: filters.action });
    if (filters.entityType) conditions.push({ entityType: filters.entityType });
    if (filters.entityId) conditions.push({ entityId: filters.entityId });
    if (filters.actorId) conditions.push({ actorId: filters.actorId });
    if (filters.from || filters.to) {
      conditions.push({
        createdAt: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) },
      });
    }
    if (scope.organizerId !== undefined) {
      const owned = await this.prisma.event.findMany({ where: { ownerId: scope.organizerId }, select: { id: true } });
      conditions.push({ entityType: 'EVENT' });
      conditions.push({
        OR: [{ eventOwnerId: scope.organizerId }, { entityId: { in: owned.map((event) => event.id) } }],
      });
    }
    const where: Prisma.AuditLogWhereInput = conditions.length > 0 ? { AND: conditions } : {};
    // Newest first; the autoincrement id breaks ties between entries written in the same millisecond.
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...toSkipTake(page) }),
    ]);
    return { total, items: rows.map(toEntry) };
  }
}
