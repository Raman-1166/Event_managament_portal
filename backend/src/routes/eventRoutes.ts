import { Router, type RequestHandler } from 'express';
import type { EventController } from '../controllers/eventController';
import { requireRole } from '../middleware/authMiddleware';
import { asyncHandler } from '../middleware/errorHandler';

export function createEventRouter(
  eventController: EventController,
  authenticate: RequestHandler,
): Router {
  const router = Router();
  const requireAdmin = requireRole('ADMIN');

  router.use(authenticate);

  router.post('/', requireAdmin, asyncHandler(eventController.create));
  router.put('/:id', requireAdmin, asyncHandler(eventController.update));
  router.delete('/:id', requireAdmin, asyncHandler(eventController.remove));

  return router;
}
