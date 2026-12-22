import { Router, type RequestHandler } from 'express';
import type { SessionController } from '../controllers/sessionController';
import { asyncHandler } from '../middleware/errorHandler';

/**
 * Mounted at /api/auth BEFORE the login rate limiter: logout needs a valid token, so it is not a
 * brute-force target and must not use up the login budget of the client's IP.
 */
export function createSessionRouter(sessionController: SessionController, authenticate: RequestHandler): Router {
  const router = Router();
  router.post('/logout', authenticate, asyncHandler(sessionController.logout));
  return router;
}
