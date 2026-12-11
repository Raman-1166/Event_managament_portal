import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { getEnv } from '../../src/config/env';
import type { Role } from '../../src/types/domain';
import { testPrisma } from './db';

export async function createTestUserWithToken(role: Role, email: string) {
  const passwordHash = await bcrypt.hash('Password123!', 4);
  const user = await testPrisma.user.create({
    data: {
      name: role === 'ADMIN' ? 'Admin User' : 'Regular User',
      email,
      passwordHash,
      role,
    },
  });
  const token = jwt.sign({ sub: user.id, email: user.email, role: user.role }, getEnv().jwtSecret, {
    expiresIn: '1h',
  });
  return { user, token };
}
