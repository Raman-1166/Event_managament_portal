import type { Request, Response } from 'express';
import type { BookingService } from '../services/bookingService';
import { IDEMPOTENCY_KEY_HEADER, IDEMPOTENT_REPLAYED_HEADER, parseIdempotencyKey } from '../utils/idempotency';
import { getRouteParam, requireAuthenticatedUser } from '../utils/requestParams';
import { bookTicketsSchema } from '../validation/bookingSchemas';

export class BookingController {
  constructor(private readonly bookingService: BookingService) {}

  book = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthenticatedUser(req);
    const eventId = getRouteParam(req.params.id, 'id');
    const idempotencyKey = parseIdempotencyKey(req.get(IDEMPOTENCY_KEY_HEADER));
    const { tickets } = bookTicketsSchema.parse(req.body);
    if (idempotencyKey === undefined) {
      const booking = await this.bookingService.bookTickets(user.id, eventId, tickets);
      res.status(201).json(booking);
      return;
    }
    // Retry-safe path: the same key + same request returns the original booking instead of a second one.
    const { booking, replayed } = await this.bookingService.bookTicketsIdempotent(
      user.id,
      eventId,
      tickets,
      idempotencyKey,
    );
    if (replayed) {
      res.set(IDEMPOTENT_REPLAYED_HEADER, 'true');
    }
    res.status(201).json(booking);
  };

  listMine = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthenticatedUser(req);
    const bookings = await this.bookingService.getUserBookings(user.id);
    res.status(200).json(bookings);
  };

  cancel = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthenticatedUser(req);
    const bookingId = getRouteParam(req.params.id, 'id');
    const cancelled = await this.bookingService.cancelBooking(user.id, bookingId);
    res.status(200).json(cancelled);
  };
}
