import { PrismaClient } from '@prisma/client';

export const testPrisma = new PrismaClient();

export async function resetDatabase(): Promise<void> {
  await testPrisma.idempotencyKey.deleteMany();
  await testPrisma.revokedToken.deleteMany();
  await testPrisma.auditLog.deleteMany();
  await testPrisma.booking.deleteMany();
  await testPrisma.event.deleteMany();
  await testPrisma.user.deleteMany();
}
