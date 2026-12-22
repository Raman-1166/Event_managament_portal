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
  const requireManager = requireRole('ADMIN', 'ORGANIZER');

  router.use(authenticate);

  router.get('/', asyncHandler(eventController.listUpcoming));
  // Register /search before /:id so Express does not match "search" as an event ID.
  router.get('/search', asyncHandler(eventController.search));
  router.get('/:id', asyncHandler(eventController.getById));

  router.post('/', requireManager, asyncHandler(eventController.create));
  router.put('/:id', requireManager, asyncHandler(eventController.update));
  router.delete('/:id', requireManager, asyncHandler(eventController.remove));
  router.post('/:id/add-seats', requireManager, asyncHandler(eventController.addSeats));
  router.put('/:id/status', requireManager, asyncHandler(eventController.setStatus));
  router.put('/:id/owner', requireAdmin, asyncHandler(eventController.changeOwner));
  router.post('/:id/book', asyncHandler(bookingController.book));

  return router;
}
