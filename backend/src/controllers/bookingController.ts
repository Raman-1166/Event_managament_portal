import type { Request, Response } from 'express';
import { z } from 'zod';
import { UnauthorizedError } from '../errors/AppError';
import type { BookingService } from '../services/bookingService';
import { getRouteParam } from '../utils/requestParams';

const bookTicketsSchema = z.object({
  tickets: z
    .number({
      required_error: 'tickets is required',
      invalid_type_error: 'tickets must be an integer',
    })
    .int('tickets must be an integer')
    .min(1, 'tickets must be at least 1'),
});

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
}
