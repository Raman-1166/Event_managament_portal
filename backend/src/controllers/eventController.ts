import type { Request, Response } from 'express';
import { canViewEvent, eventListScope, type Viewer } from '../config/eventRules';
import { NotFoundError, ValidationError } from '../errors/AppError';
import type { EventSearchOptions, EventService, ManageContext } from '../services/eventService';
import type { AuthenticatedUser } from '../types/domain';
import { parseIfMatch } from '../utils/ifMatch'; // [P4]
import { parsePageQuery, setPaginationHeaders, splitPageQuery } from '../utils/pagination';
import { getRouteParam, requireAuthenticatedUser } from '../utils/requestParams';
import {
  changeEventOwnerSchema, // [P4]
  parseEventListQuery,
  splitEventListQuery,
  updateEventStatusSchema,
} from '../validation/eventFieldSchemas';
import {
  addSeatsSchema,
  createEventSchema,
  searchEventsQuerySchema,
  updateEventSchema,
} from '../validation/eventSchemas';

/** Every event route runs `authenticate` first; without a user, fall back to the most restricted view. */
function viewerOf(req: Request): Viewer {
  return { id: req.user?.id ?? '', role: req.user?.role ?? 'USER' };
}

/** [P4] The audit trail records exactly these three fields of the caller. */
function actorOf(req: Request): AuthenticatedUser {
  const { id, email, role } = requireAuthenticatedUser(req);
  return { id, email, role };
}

/** [P4] Caller + the version from If-Match (key omitted when the client sent no precondition). */
function manageContext(req: Request): ManageContext {
  const expectedVersion = parseIfMatch(req.get('If-Match'));
  const actor = actorOf(req);
  return expectedVersion === undefined ? { actor } : { actor, expectedVersion };
}

function bodyHas(req: Request, key: string): boolean {
  return typeof req.body === 'object' && req.body !== null && key in req.body;
}

/** [P4] ownerId / version are not event fields a form may set: say where they go instead of ignoring them. */
function rejectManagedFields(req: Request): void {
  if (bodyHas(req, 'ownerId')) {
    throw new ValidationError(
      'ownerId cannot be set here: the creator owns the event; an admin reassigns it with PUT /api/events/{id}/owner',
    );
  }
  if (bodyHas(req, 'version')) {
    throw new ValidationError('version is not writable; send the version you last saw as an If-Match header');
  }
}

export class EventController {
  constructor(private readonly eventService: EventService) {}

  /** Body stays a plain array (backward compatible); totals/links travel in X-Total-Count & Link headers. */
  listUpcoming = async (req: Request, res: Response): Promise<void> => {
    const page = parsePageQuery(req.query);
    const { sort, status, owner } = parseEventListQuery(req.query); // `when` is search-only: this list is upcoming
    const scope = eventListScope(viewerOf(req), { status, owner }); // users: PUBLISHED only; [P4] owner
    const { items, total } = await this.eventService.listUpcomingEvents(page, { sort, ...scope });
    setPaginationHeaders(req, res, page, total);
    res.status(200).json(items);
  };

  search = async (req: Request, res: Response): Promise<void> => {
    const { page, filters: withoutPage } = splitPageQuery(req.query);
    const { list, filters: rawFilters } = splitEventListQuery(withoutPage);
    const filters = searchEventsQuerySchema.parse(rawFilters);
    const scope = eventListScope(viewerOf(req), { status: list.status, owner: list.owner });
    const options: EventSearchOptions = { sort: list.sort, ...scope, ...(list.when ? { when: list.when } : {}) };
    const { items, total } = await this.eventService.searchEvents(filters, page, options);
    setPaginationHeaders(req, res, page, total);
    res.status(200).json(items);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const id = getRouteParam(req.params.id, 'id');
    const event = await this.eventService.getEventById(id);
    if (!canViewEvent(viewerOf(req), event)) {
      throw new NotFoundError('Event not found'); // a draft does not exist for users or other organizers
    }
    res.status(200).json(event);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    rejectManagedFields(req);
    const payload = createEventSchema.parse(req.body);
    const created = await this.eventService.createEvent(payload, { actor: actorOf(req) });
    res.status(201).json(created);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const id = getRouteParam(req.params.id, 'id');
    const ctx = manageContext(req); // a malformed If-Match is a 400 before anything else
    if (bodyHas(req, 'seatsAvailable')) {
      // Writing a stale seatsAvailable overwrote concurrent bookings (audit F-08). Explicit 400 rather
      // than silently ignoring the field, so an old admin form fails loudly instead of "saving".
      throw new ValidationError(
        'seatsAvailable is managed by bookings; change capacity with totalSeats or POST /api/events/{id}/add-seats',
      );
    }
    if (bodyHas(req, 'status')) {
      // Same reasoning: a status change has rules (no unpublish with bookings, COMPLETED is final...).
      throw new ValidationError('status cannot be changed here; use PUT /api/events/{id}/status');
    }
    rejectManagedFields(req);
    const payload = updateEventSchema.parse(req.body);
    if (Object.keys(payload).length === 0) {
      throw new ValidationError('At least one field must be provided for update');
    }
    const updated = await this.eventService.updateEvent(id, payload, ctx);
    res.status(200).json(updated);
  };

  /** Publish / unpublish / complete: DRAFT -> PUBLISHED -> COMPLETED, rules in config/eventRules.ts. */
  setStatus = async (req: Request, res: Response): Promise<void> => {
    const id = getRouteParam(req.params.id, 'id');
    const ctx = manageContext(req);
    const { status } = updateEventStatusSchema.parse(req.body);
    const updated = await this.eventService.updateEventStatus(id, status, ctx);
    res.status(200).json(updated);
  };

  addSeats = async (req: Request, res: Response): Promise<void> => {
    const id = getRouteParam(req.params.id, 'id');
    const ctx = manageContext(req);
    const { seats } = addSeatsSchema.parse(req.body);
    const updated = await this.eventService.addSeats(id, seats, ctx);
    res.status(200).json(updated);
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const id = getRouteParam(req.params.id, 'id');
    await this.eventService.deleteEvent(id, manageContext(req));
    res.status(204).send();
  };

  /** [P4] Admin only (route). Body { ownerId: "<user id>" | null }. */
  changeOwner = async (req: Request, res: Response): Promise<void> => {
    const id = getRouteParam(req.params.id, 'id');
    const ctx = manageContext(req);
    const { ownerId } = changeEventOwnerSchema.parse(req.body);
    const updated = await this.eventService.changeOwner(id, ownerId, ctx);
    res.status(200).json(updated);
  };
}
