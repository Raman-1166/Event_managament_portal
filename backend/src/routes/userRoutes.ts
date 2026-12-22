// Phase 4: user management (admin only).
import { Router, type RequestHandler } from 'express';
import type { UserController } from '../controllers/userController';
import { requireRole } from '../middleware/authMiddleware';
import { asyncHandler } from '../middleware/errorHandler';

export function createUserRouter(users: UserController, authenticate: RequestHandler): Router {
  const router = Router();
  const adminOnly = [authenticate, requireRole('ADMIN')];
  router.get('/', ...adminOnly, asyncHandler(users.list));
  router.put('/:id/role', ...adminOnly, asyncHandler(users.changeRole));
  return router;
}
