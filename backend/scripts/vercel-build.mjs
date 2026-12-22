import { execSync } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';

function run(command) {
  execSync(command, { stdio: 'inherit' });
}

const postgresSchema = 'prisma-postgres/schema.prisma';

console.log('Generating Prisma Client for PostgreSQL...');
run(`npx prisma generate --schema ${postgresSchema}`);

const databaseUrl = process.env.DATABASE_URL ?? '';
if (databaseUrl.startsWith('postgres://') || databaseUrl.startsWith('postgresql://')) {
  console.log('Applying PostgreSQL migrations...');
  run(`npx prisma migrate deploy --schema ${postgresSchema}`);

  if (process.env.ADMIN_EMAIL?.trim() && process.env.ADMIN_PASSWORD?.trim()) {
    console.log('Running idempotent seed...');
    run('npx tsx prisma/seed.ts');
  } else {
    console.log('Skipping seed: ADMIN_EMAIL or ADMIN_PASSWORD not set.');
  }
} else {
  console.log('Skipping PostgreSQL migrate/seed: DATABASE_URL is not configured yet.');
}

console.log('Type-checking & building backend...');
run('npx tsc');
