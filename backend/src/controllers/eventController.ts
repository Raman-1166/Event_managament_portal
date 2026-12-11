import type { Request, Response } from 'express';
import { ValidationError } from '../errors/AppError';
import type { EventService } from '../services/eventService';
import { getRouteParam } from '../utils/requestParams';
import {
  addSeatsSchema,
  createEventSchema,
  searchEventsQuerySchema,
  updateEventSchema,
} from '../validation/eventSchemas';

export class EventController {
  constructor(private readonly eventService: EventService) {}

  listUpcoming = async (_req: Request, res: Response): Promise<void> => {
    const events = await this.eventService.listUpcomingEvents();
    res.status(200).json(events);
  };

  search = async (req: Request, res: Response): Promise<void> => {
    const filters = searchEventsQuerySchema.parse(req.query);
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

  addSeats = async (req: Request, res: Response): Promise<void> => {
    const id = getRouteParam(req.params.id, 'id');
    const { seats } = addSeatsSchema.parse(req.body);
    const updated = await this.eventService.addSeats(id, seats);
    res.status(200).json(updated);
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const id = getRouteParam(req.params.id, 'id');
    await this.eventService.deleteEvent(id);
    res.status(204).send();
  };
}
