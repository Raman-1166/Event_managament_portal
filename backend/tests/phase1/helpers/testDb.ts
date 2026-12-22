// Phase 1 test helper: a throw-away SQLite database built from prisma/migrations (no Prisma CLI needed).
// Uses the generated @prisma/client, so run `npx prisma generate` after applying the schema change.
import { PrismaClient } from '@prisma/client';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** Folder with the migration subfolders. Override with TEST_MIGRATIONS_DIR if yours lives elsewhere. */
const MIGRATIONS_DIR = path.resolve(process.env.TEST_MIGRATIONS_DIR ?? 'prisma/migrations');

/** All migration.sql files in apply order (Prisma's folder names start with a timestamp). */
export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => path.join(MIGRATIONS_DIR, name, 'migration.sql'));
}

function sqlStatements(file: string): string[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);
}

/** Needs a single-connection client: the PRAGMAs in table-redefinition migrations are per connection. */
export async function applyMigrationFiles(prisma: PrismaClient, files: string[]): Promise<void> {
  for (const file of files) {
    for (const statement of sqlStatements(file)) {
      await prisma.$executeRawUnsafe(statement);
    }
  }
}

export interface TestDb {
  prisma: PrismaClient;
  cleanup(): Promise<void>;
}

/**
 * `connection_limit=1`: Prisma + SQLite live-locks under concurrent interactive transactions with the
 * default pool (audit F-07); one connection serialises them instead.
 */
export async function createTestDb(options: { migrations?: string[] } = {}): Promise<TestDb> {
  const dir = mkdtempSync(path.join(tmpdir(), 'phase1-db-'));
  const url = `file:${path.join(dir, 'test.db')}?connection_limit=1`;
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  await applyMigrationFiles(prisma, options.migrations ?? migrationFiles());
  return {
    prisma,
    cleanup: async () => {
      await prisma.$disconnect();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export const FUTURE = new Date('2030-01-15T18:30:00.000Z');
export const PAST = new Date('2020-11-01T18:30:00.000Z');
