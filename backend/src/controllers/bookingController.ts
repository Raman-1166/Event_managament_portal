import type { Request, Response } from 'express';
import { UnauthorizedError } from '../errors/AppError';
import type { BookingService } from '../services/bookingService';
import { getRouteParam } from '../utils/requestParams';
import { bookTicketsSchema } from '../validation/bookingSchemas';

export class BookingController {
  constructor(private readonly bookingService: BookingService) {}

  book = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required');
    }
    const eventId = getRouteParam(req.params.id, 'id');
    const { tickets } = bookTicketsSchema.parse(req.body);
    const booking = await this.bookingService.bookTickets(req.user.id, eventId, tickets);
    res.status(201).json(booking);
  };

  listMine = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required');
    }
    const bookings = await this.bookingService.getUserBookings(req.user.id);
    res.status(200).json(bookings);
  };

  cancel = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required');
    }
    const bookingId = getRouteParam(req.params.id, 'id');
    const cancelled = await this.bookingService.cancelBooking(req.user.id, bookingId);
    res.status(200).json(cancelled);
  };
}
