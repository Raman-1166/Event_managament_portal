import cors from 'cors';
import express, { type Express } from 'express';
import { getEnv } from './config/env';
import { prisma } from './config/prisma';
import { AuthController } from './controllers/authController';
import { EventController } from './controllers/eventController';
import { createAuthenticateMiddleware } from './middleware/authMiddleware';
import { errorHandler } from './middleware/errorHandler';
import { PrismaEventRepository } from './repositories/eventRepository';
import { PrismaUserRepository } from './repositories/userRepository';
import { createAuthRouter } from './routes/authRoutes';
import { createEventRouter } from './routes/eventRoutes';
import { AuthService } from './services/authService';
import { EventService } from './services/eventService';
import type { Clock } from './types/domain';
import { SystemClock } from './utils/clock';

export interface AppDependencies {
  clock?: Clock;
}

export function createApp(deps: AppDependencies = {}): Express {
  const app = express();
  const env = getEnv();
  const clock = deps.clock ?? new SystemClock();

  app.use(cors({ origin: env.corsOrigin }));
  app.use(express.json());

  const authenticate = createAuthenticateMiddleware(env.jwtSecret);

  const userRepo = new PrismaUserRepository(prisma);
  const authService = new AuthService(userRepo, {
    jwtSecret: env.jwtSecret,
    jwtExpiresIn: env.jwtExpiresIn,
  });
  const authController = new AuthController(authService);

  const eventRepo = new PrismaEventRepository(prisma);
  const eventService = new EventService(eventRepo, clock);
  const eventController = new EventController(eventService);

  app.use('/api/auth', createAuthRouter(authController));
  app.use('/api/events', createEventRouter(eventController, authenticate));

  app.use(errorHandler);
  return app;
}
