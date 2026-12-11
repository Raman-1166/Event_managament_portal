import { describe, it, expect, beforeEach } from 'vitest';
import bcrypt from 'bcrypt';
import { seedDatabase } from '../../src/utils/seed';
import { resetDatabase, testPrisma } from '../helpers/db';

describe('seedDatabase', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('throws an error when ADMIN_EMAIL or ADMIN_PASSWORD is missing', async () => {
    await expect(
      seedDatabase(testPrisma, { adminEmail: '', adminPassword: 'Password123!' }),
    ).rejects.toThrow(/ADMIN_EMAIL/i);

    await expect(
      seedDatabase(testPrisma, { adminEmail: 'admin@example.com', adminPassword: '' }),
    ).rejects.toThrow(/ADMIN_PASSWORD/i);
  });

  it('creates an ADMIN user and sample events across all categories', async () => {
    const result = await seedDatabase(testPrisma, {
      adminEmail: 'Admin@Example.com',
      adminPassword: 'AdminPassword123!',
      adminName: 'Root Admin',
      saltRounds: 4,
    });

    expect(result.admin.email).toBe('admin@example.com');
    expect(result.admin.role).toBe('ADMIN');
    expect(result.admin.name).toBe('Root Admin');

    const storedAdmin = await testPrisma.user.findUniqueOrThrow({
      where: { email: 'admin@example.com' },
    });
    expect(await bcrypt.compare('AdminPassword123!', storedAdmin.passwordHash)).toBe(true);

    const events = await testPrisma.event.findMany();
    expect(events.length).toBeGreaterThanOrEqual(4);
    const categories = new Set(events.map((e) => e.category));
    expect(categories).toEqual(new Set(['concert', 'conference', 'sports', 'theatre']));
  });

  it('is idempotent when run multiple times', async () => {
    const config = {
      adminEmail: 'admin@example.com',
      adminPassword: 'AdminPassword123!',
      saltRounds: 4,
    };

    await seedDatabase(testPrisma, config);
    await seedDatabase(testPrisma, config);

    const admins = await testPrisma.user.findMany({ where: { email: 'admin@example.com' } });
    expect(admins).toHaveLength(1);

    const events = await testPrisma.event.findMany();
    const uniqueCodes = new Set(events.map((e) => e.code));
    expect(events.length).toBe(uniqueCodes.size);
  });
});
