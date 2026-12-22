import type { Prisma, PrismaClient } from '@prisma/client';
import { ConflictError, NotFoundError } from '../errors/AppError';
import type { Role } from '../types/domain';
import { toSkipTake, type Page, type PageRequest } from '../utils/pagination';
import { containsInsensitive } from '../utils/prismaFilters';
import { runWithSqliteRetry } from '../utils/prismaTransaction';
import { writeAuditEntry, type AuditContext } from './auditLogRepository';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: string;
  createdAt: Date;
}

export interface CreateUserData {
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
}

/** [P4] What admin screens get: never the password hash. */
export interface UserSummary {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: Date;
}

/** [P4] GET /api/users filters. */
export interface UserListFilters {
  role?: Role;
  /** Part of the name or email (SQLite LIKE: case-insensitive for ASCII). */
  q?: string;
}

export interface UserRepository {
  findByEmail(email: string): Promise<UserRecord | null>;
  findById(id: string): Promise<UserRecord | null>;
  create(data: CreateUserData): Promise<UserRecord>;
  /** [P4] */
  list(filters: UserListFilters, page: PageRequest): Promise<Page<UserSummary>>;
  /** [P4] Guards LAST_ADMIN and USER_OWNS_EVENTS in the same transaction as the write; audited. */
  changeRole(id: string, role: Role, options?: { audit?: AuditContext }): Promise<UserSummary>;
}

const summarySelect = { id: true, name: true, email: true, role: true, createdAt: true } as const;

export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findByEmail(email: string): Promise<UserRecord | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findById(id: string): Promise<UserRecord | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  create(data: CreateUserData): Promise<UserRecord> {
    return this.prisma.user.create({ data });
  }

  async list(filters: UserListFilters, page: PageRequest): Promise<Page<UserSummary>> {
    const where: Prisma.UserWhereInput = {
      ...(filters.role ? { role: filters.role } : {}),
      ...(filters.q
        ? { OR: [{ name: containsInsensitive(filters.q) }, { email: containsInsensitive(filters.q) }] }
        : {}),
    };
    const [total, items] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: summarySelect,
        orderBy: [{ email: 'asc' }, { id: 'asc' }],
        ...toSkipTake(page),
      }),
    ]);
    return { items, total };
  }

  changeRole(id: string, role: Role, options: { audit?: AuditContext } = {}): Promise<UserSummary> {
    return runWithSqliteRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await tx.user.findUnique({ where: { id }, select: summarySelect });
        if (!current) throw new NotFoundError('User not found');
        if (current.role === role) return current; // nothing to change, nothing to log

        if (current.role === 'ADMIN' && (await tx.user.count({ where: { role: 'ADMIN' } })) <= 1) {
          throw new ConflictError('The last admin cannot be demoted; make another user ADMIN first', 'LAST_ADMIN');
        }
        if (role === 'USER') {
          const owned = await tx.event.count({ where: { ownerId: id } });
          if (owned > 0) {
            throw new ConflictError(
              `Reassign the ${owned} event${owned === 1 ? '' : 's'} this user owns before making them a USER`,
              'USER_OWNS_EVENTS',
            );
          }
        }

        const updated = await tx.user.update({ where: { id }, data: { role }, select: summarySelect });
        if (options.audit) {
          await writeAuditEntry(tx, options.audit, {
            action: 'USER_ROLE_CHANGED',
            entityType: 'USER',
            entityId: id,
            entityLabel: current.email,
            eventOwnerId: null,
            before: { role: current.role },
            after: { role },
          });
        }
        return updated;
      }),
    );
  }
}
