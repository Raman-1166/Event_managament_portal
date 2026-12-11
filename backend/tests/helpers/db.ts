import { PrismaClient } from '@prisma/client';

export const testPrisma = new PrismaClient();

export async function resetDatabase(): Promise<void> {
  await testPrisma.booking.deleteMany();
  await testPrisma.event.deleteMany();
  await testPrisma.user.deleteMany();
}
