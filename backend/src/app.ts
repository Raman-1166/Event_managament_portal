import cors from 'cors';
import express, { type Express } from 'express';
import { getEnv } from './config/env';
import { prisma } from './config/prisma';
import { AuthController } from './controllers/authController';
import { BookingController } from './controllers/bookingController';
import { EventController } from './controllers/eventController';
import { openApiSpec, renderSwaggerHtml } from './docs/openApiSpec';
import { createAuthenticateMiddleware } from './middleware/authMiddleware';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { PrismaBookingRepository } from './repositories/bookingRepository';
import { PrismaEventRepository } from './repositories/eventRepository';
import { PrismaUserRepository } from './repositories/userRepository';
import { createAuthRouter } from './routes/authRoutes';
import { createBookingRouter } from './routes/bookingRoutes';
import { createEventRouter } from './routes/eventRoutes';
import { AuthService } from './services/authService';
import { BookingService } from './services/bookingService';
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

  const bookingRepo = new PrismaBookingRepository(prisma);
  const bookingService = new BookingService(bookingRepo, clock);
  const bookingController = new BookingController(bookingService);

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });
  app.get('/api/openapi.json', (_req, res) => {
    res.status(200).json(openApiSpec);
  });
  app.get('/api/docs', (_req, res) => {
    res.status(200).type('html').send(renderSwaggerHtml());
  });

  app.use('/api/auth', createAuthRouter(authController));
  app.use('/api/events', createEventRouter(eventController, bookingController, authenticate));
  app.use('/api/bookings', createBookingRouter(bookingController, authenticate));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
