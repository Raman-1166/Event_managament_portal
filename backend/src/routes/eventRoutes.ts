import { Router, type RequestHandler } from 'express';
import type { BookingController } from '../controllers/bookingController';
import type { EventController } from '../controllers/eventController';
import { requireRole } from '../middleware/authMiddleware';
import { asyncHandler } from '../middleware/errorHandler';

export function createEventRouter(
  eventController: EventController,
  bookingController: BookingController,
  authenticate: RequestHandler,
): Router {
  const router = Router();
  const requireAdmin = requireRole('ADMIN');

  router.use(authenticate);

  router.get('/', asyncHandler(eventController.listUpcoming));
  // Register /search before /:id so Express does not match "search" as an event ID.
  router.get('/search', asyncHandler(eventController.search));

  router.post('/', requireAdmin, asyncHandler(eventController.create));
  router.put('/:id', requireAdmin, asyncHandler(eventController.update));
  router.delete('/:id', requireAdmin, asyncHandler(eventController.remove));
  router.post('/:id/add-seats', requireAdmin, asyncHandler(eventController.addSeats));
  router.post('/:id/book', asyncHandler(bookingController.book));

  return router;
}
