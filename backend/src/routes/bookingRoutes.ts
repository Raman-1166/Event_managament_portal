import { Router, type RequestHandler } from 'express';
import type { BookingController } from '../controllers/bookingController';
import { asyncHandler } from '../middleware/errorHandler';

export function createBookingRouter(
  bookingController: BookingController,
  authenticate: RequestHandler,
): Router {
  const router = Router();

  router.use(authenticate);

  router.get('/me', asyncHandler(bookingController.listMine));
  router.post('/:id/cancel', asyncHandler(bookingController.cancel));

  return router;
}
