import type { Request, Response } from 'express';
import { z } from 'zod';
import { ValidationError } from '../errors/AppError';
import type { EventService } from '../services/eventService';
import { EVENT_CATEGORIES } from '../types/domain';
import { getRouteParam } from '../utils/requestParams';

const isoDateSchema = z
  .string()
  .trim()
  .refine(
    (value) => /^\d{4}-\d{2}-\d{2}/.test(value) && !Number.isNaN(Date.parse(value)),
    'dateTime must be a valid ISO date string',
  )
  .transform((value) => new Date(value));

const createEventSchema = z.object({
  code: z.string().trim().min(1, 'Event code is required').max(50, 'Event code is too long'),
  name: z.string().trim().min(1, 'Event name is required').max(150, 'Event name is too long'),
  venue: z.string().trim().min(1, 'Venue is required').max(150, 'Venue is too long'),
  category: z.enum(EVENT_CATEGORIES, {
    errorMap: () => ({
      message: `Category must be one of: ${EVENT_CATEGORIES.join(', ')}`,
    }),
  }),
  dateTime: isoDateSchema,
  ticketPrice: z
    .number()
    .int('Ticket price must be an integer')
    .min(0, 'Ticket price must be >= 0'),
  seatsAvailable: z
    .number()
    .int('Seats available must be an integer')
    .min(0, 'Seats available must be >= 0'),
});

const updateEventSchema = createEventSchema.partial();

export class EventController {
  constructor(private readonly eventService: EventService) {}

  create = async (req: Request, res: Response): Promise<void> => {
    const payload = createEventSchema.parse(req.body);
    const created = await this.eventService.createEvent(payload);
    res.status(201).json(created);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const id = getRouteParam(req.params.id, 'id');
    const payload = updateEventSchema.parse(req.body);
    if (Object.keys(payload).length === 0) {
      throw new ValidationError('At least one field must be provided for update');
    }
    const updated = await this.eventService.updateEvent(id, payload);
    res.status(200).json(updated);
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const id = getRouteParam(req.params.id, 'id');
    await this.eventService.deleteEvent(id);
    res.status(204).send();
  };
}
