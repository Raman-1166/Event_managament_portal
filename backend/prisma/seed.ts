import dotenv from 'dotenv';
import { prisma } from '../src/config/prisma';
import { seedDatabase } from '../src/utils/seed';

dotenv.config();

async function main(): Promise<void> {
  const result = await seedDatabase(prisma, {
    // Lower-case to match authController's email normalisation (otherwise the admin cannot log in).
    adminEmail: (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase(),
    adminPassword: process.env.ADMIN_PASSWORD ?? '',
    adminName: process.env.ADMIN_NAME,
  });

  console.log(`Seeded admin: ${result.admin.email} (${result.admin.role})`);
  console.log(`Seeded ${result.events.length} sample events.`);
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
