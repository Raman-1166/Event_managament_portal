// Phase 4 test fixtures: users with a role, event data, actors and strictly increasing audit timestamps.
import type { PrismaClient } from '@prisma/client';
import type { CreateEventData } from '../../../src/repositories/eventRepository';
import type { AuthenticatedUser, Role } from '../../../src/types/domain';

export const NOW = new Date('2030-01-01T00:00:00.000Z');
export const hoursFromNow = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
export const clock = { now: () => NOW };

let seq = 0;
export function nextSeq(): number {
  seq += 1;
  return seq;
}

export interface UserRow {
  id: string;
  name: string;
  email: string;
  role: string;
}

export async function makeUser(prisma: PrismaClient, role: Role, label: string = role.toLowerCase()): Promise<UserRow> {
  const n = nextSeq();
  return prisma.user.create({
    data: { name: `${label} ${n}`, email: `${label}${n}@example.com`, passwordHash: 'x', role },
    select: { id: true, name: true, email: true, role: true },
  });
}

/** What authenticate puts on req.user (and what the audit trail records as the actor). */
export function actorOf(user: UserRow): AuthenticatedUser {
  return { id: user.id, email: user.email, role: user.role as Role };
}

export function eventData(overrides: Partial<CreateEventData> = {}): CreateEventData {
  const n = nextSeq();
  return {
    code: `P4-${n}`,
    name: `Show ${n}`,
    venue: 'Main Hall',
    category: 'concert',
    dateTime: hoursFromNow(24 * 30),
    ticketPrice: 50_000,
    seatsAvailable: 10,
    ...overrides,
  };
}

let tick = 0;
/** Distinct, increasing timestamps: SQLite ordering ties would make "newest first" assertions flaky. */
export function nextAt(): Date {
  tick += 1;
  return new Date(NOW.getTime() - 24 * 3_600_000 + tick * 1000);
}

export function auditContext(user: UserRow, at: Date = nextAt()) {
  return { actor: actorOf(user), at };
}
