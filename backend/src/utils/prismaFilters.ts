import type { Prisma } from '@prisma/client';

function isPostgresUrl(url: string | undefined): boolean {
  if (!url) return false;
  return url.startsWith('postgres://') || url.startsWith('postgresql://');
}

/**
 * SQLite LIKE (`contains`) is case-insensitive for ASCII, whereas PostgreSQL `contains` is
 * case-sensitive unless `mode: 'insensitive'` is passed.
 */
export function containsInsensitive(value: string): Prisma.StringFilter {
  if (isPostgresUrl(process.env.DATABASE_URL_POOLED ?? process.env.DATABASE_URL)) {
    return { contains: value, mode: 'insensitive' } as unknown as Prisma.StringFilter;
  }
  return { contains: value };
}
