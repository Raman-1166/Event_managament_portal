import { execSync } from 'node:child_process';
import path from 'node:path';

export default async function globalSetup(): Promise<void> {
  const backendRoot = path.resolve(__dirname, '..');
  const testEnv = {
    ...process.env,
    DATABASE_URL: 'file:./test.db',
  };

  execSync('npx prisma migrate deploy', {
    cwd: backendRoot,
    env: testEnv,
    stdio: 'inherit',
  });
}
