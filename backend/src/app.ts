import cors from 'cors';
import express, { type Express } from 'express';
import { HOUR_MS } from './config/bookingRules';
import { getEnv } from './config/env';
import { prisma } from './config/prisma';
import { AuditLogController } from './controllers/auditLogController';
import { AuthController } from './controllers/authController';
import { BookingController } from './controllers/bookingController';
import { EventController } from './controllers/eventController';
import { SessionController } from './controllers/sessionController';
import { UserController } from './controllers/userController';
// Adjust this path if openApiSpec.ts lives elsewhere (use the module createDocsRouter imports).
import { renderSwaggerHtml } from './docs/openApiSpec';
import { createAuthenticateMiddleware } from './middleware/authMiddleware';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { createAuthRateLimiter, createSecurityHeaders } from './middleware/security';
import { PrismaAuditLogRepository } from './repositories/auditLogRepository';
import { PrismaBookingRepository } from './repositories/bookingRepository';
import { PrismaEventRepository } from './repositories/eventRepository';
import { PrismaRevokedTokenRepository } from './repositories/revokedTokenRepository';
import { PrismaUserRepository } from './repositories/userRepository';
import { createAuditLogRouter } from './routes/auditLogRoutes';
import { createAuthRouter } from './routes/authRoutes';
import { createBookingRouter } from './routes/bookingRoutes';
import { createDocsRouter } from './routes/docsRoutes';
import { createEventRouter } from './routes/eventRoutes';
import { createSessionRouter } from './routes/sessionRoutes';
import { createUserRouter } from './routes/userRoutes';
import { AuditLogService } from './services/auditLogService';
import { AuthService } from './services/authService';
import { BookingService } from './services/bookingService';
import { EventService } from './services/eventService';
import { SessionService } from './services/sessionService';
import { UserService } from './services/userService';
import { ROLES, type Clock, type Role } from './types/domain';
import { SystemClock } from './utils/clock';
import { IDEMPOTENT_REPLAYED_HEADER } from './utils/idempotency';
import { PAGINATION_HEADERS } from './utils/pagination';

export interface AppDependencies {
  clock?: Clock;
  /** Auth rate limiting. Defaults to ON, except under NODE_ENV=test (keeps the existing suite free of 429s). */
  rateLimit?: boolean;
}

const isRole = (value: string): value is Role => (ROLES as readonly string[]).includes(value);

export function createApp(deps: AppDependencies = {}): Express {
  const app = express();
  const env = getEnv();
  const clock = deps.clock ?? new SystemClock();

  app.disable('x-powered-by');
  if (env.trustProxyHops > 0) {
    app.set('trust proxy', env.trustProxyHops); // real client IPs behind Render/Railway/Nginx
  }
  app.use(createSecurityHeaders({ docsHtml: renderSwaggerHtml() }));
  // exposedHeaders: lets the browser app read X-Total-Count / Link on paginated lists and Idempotent-Replayed.
  // The Idempotency-Key REQUEST header needs no entry: cors() reflects the preflight's requested headers.
  app.use(cors({ origin: env.corsOrigin, exposedHeaders: [...PAGINATION_HEADERS, IDEMPOTENT_REPLAYED_HEADER] }));
  app.use(express.json({ limit: '32kb' }));

  const userRepo = new PrismaUserRepository(prisma);
  const sessionService = new SessionService(new PrismaRevokedTokenRepository(prisma), clock);
  const authenticate = createAuthenticateMiddleware(env.jwtSecret, {
    // Logged-out tokens are refused even though their signature and expiry are still valid.
    isTokenRevoked: (token) => sessionService.isRevoked(token),
    // Re-read the user on each request: deleted users get 401, role changes apply immediately.
    resolveUser: async (id) => {
      const user = await userRepo.findById(id);
      return user && isRole(user.role) ? { id: user.id, email: user.email, role: user.role } : null;
    },
  });
  const authService = new AuthService(userRepo, {
    jwtSecret: env.jwtSecret,
    jwtExpiresIn: env.jwtExpiresIn,
  });
  const authController = new AuthController(authService);
  const sessionController = new SessionController(sessionService);

  const eventRepo = new PrismaEventRepository(prisma);
  const eventService = new EventService(eventRepo, clock);
  const eventController = new EventController(eventService);

  const bookingRepo = new PrismaBookingRepository(prisma);
  const bookingService = new BookingService(bookingRepo, clock, {
    cancellationCutoffMs: env.cancellationCutoffHours * HOUR_MS,
  });
  const bookingController = new BookingController(bookingService);

  // Phase 4: user/role management and the audit trail.
  const userController = new UserController(new UserService(userRepo, clock));
  const auditLogController = new AuditLogController(new AuditLogService(new PrismaAuditLogRepository(prisma)));

  const rateLimitEnabled = deps.rateLimit ?? env.nodeEnv !== 'test';
  const authRateLimit = rateLimitEnabled ? [createAuthRateLimiter()] : [];

  app.use('/api', createDocsRouter());
  app.use('/api/auth', createSessionRouter(sessionController, authenticate)); // before the login limiter
  app.use('/api/auth', ...authRateLimit, createAuthRouter(authController));
  app.use('/api/events', createEventRouter(eventController, bookingController, authenticate));
  app.use('/api/bookings', createBookingRouter(bookingController, authenticate));
  app.use('/api/users', createUserRouter(userController, authenticate));
  app.use('/api/audit-logs', createAuditLogRouter(auditLogController, authenticate));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
