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

function emptyToUndefined(value: unknown): unknown {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
}

const optionalQueryString = z.preprocess(emptyToUndefined, z.string().trim().optional());

const optionalQueryDate = z.preprocess(emptyToUndefined, isoDateSchema.optional());

const optionalQueryInt = z.preprocess((value) => {
  const cleaned = emptyToUndefined(value);
  if (cleaned === undefined) {
    return undefined;
  }
  if (typeof cleaned === 'number') {
    return cleaned;
  }
  if (typeof cleaned === 'string' && /^-?\d+$/.test(cleaned.trim())) {
    return Number(cleaned.trim());
  }
  return Number.NaN;
}, z.number().int('Price filter must be a valid integer').min(0, 'Price filter must be >= 0').optional());

const searchQuerySchema = z
  .object({
    name: optionalQueryString,
    venue: optionalQueryString,
    category: z.preprocess(
      emptyToUndefined,
      z
        .enum(EVENT_CATEGORIES, {
          errorMap: () => ({
            message: `Category must be one of: ${EVENT_CATEGORIES.join(', ')}`,
          }),
        })
        .optional(),
    ),
    dateFrom: optionalQueryDate,
    dateTo: optionalQueryDate,
    minPrice: optionalQueryInt,
    maxPrice: optionalQueryInt,
  })
  .refine((q) => q.minPrice === undefined || q.maxPrice === undefined || q.minPrice <= q.maxPrice, {
    message: 'minPrice cannot be greater than maxPrice',
  })
  .refine((q) => q.dateFrom === undefined || q.dateTo === undefined || q.dateFrom <= q.dateTo, {
    message: 'dateFrom cannot be after dateTo',
  });

export class EventController {
  constructor(private readonly eventService: EventService) {}

  listUpcoming = async (_req: Request, res: Response): Promise<void> => {
    const events = await this.eventService.listUpcomingEvents();
    res.status(200).json(events);
  };

  search = async (req: Request, res: Response): Promise<void> => {
    const filters = searchQuerySchema.parse(req.query);
    const events = await this.eventService.searchEvents(filters);
    res.status(200).json(events);
  };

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
