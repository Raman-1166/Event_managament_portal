import { execSync } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';

function run(command, extraEnv) {
  execSync(command, {
    stdio: 'inherit',
    env: extraEnv ? { ...process.env, ...extraEnv } : process.env,
  });
}

const postgresSchema = 'prisma-postgres/schema.prisma';

console.log('Generating Prisma Client for PostgreSQL...');
run(`npx prisma generate --schema ${postgresSchema}`);

const directDatabaseUrl =
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  '';

if (directDatabaseUrl.startsWith('postgres://') || directDatabaseUrl.startsWith('postgresql://')) {
  console.log('Applying PostgreSQL migrations...');
  run(`npx prisma migrate deploy --schema ${postgresSchema}`, {
    DATABASE_URL: directDatabaseUrl,
  });

  if (process.env.ADMIN_EMAIL?.trim() && process.env.ADMIN_PASSWORD?.trim()) {
    console.log('Running idempotent seed...');
    run('npx tsx prisma/seed.ts', { DATABASE_URL: directDatabaseUrl });
  } else {
    console.log('Skipping seed: ADMIN_EMAIL or ADMIN_PASSWORD not set.');
  }
} else {
  console.log('Skipping PostgreSQL migrate/seed: DATABASE_URL is not configured yet.');
}

// Type-check without emitting dist/ so @vercel/backends bundles src/index.ts directly
// instead of auto-detecting dist/app.js as a prebuilt entrypoint.
console.log('Type-checking backend...');
run('npx tsc --noEmit');
