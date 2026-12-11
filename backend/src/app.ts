import cors from 'cors';
import express, { type Express } from 'express';
import { getEnv } from './config/env';
import { prisma } from './config/prisma';
import { AuthController } from './controllers/authController';
import { errorHandler } from './middleware/errorHandler';
import { PrismaUserRepository } from './repositories/userRepository';
import { createAuthRouter } from './routes/authRoutes';
import { AuthService } from './services/authService';

export function createApp(): Express {
  const app = express();
  const env = getEnv();

  app.use(cors({ origin: env.corsOrigin }));
  app.use(express.json());

  const userRepo = new PrismaUserRepository(prisma);
  const authService = new AuthService(userRepo, {
    jwtSecret: env.jwtSecret,
    jwtExpiresIn: env.jwtExpiresIn,
  });
  const authController = new AuthController(authService);

  app.use('/api/auth', createAuthRouter(authController));

  app.use(errorHandler);
  return app;
}
