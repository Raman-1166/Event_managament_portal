import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventService } from '../../src/services/eventService';
import type { EventRecord, EventRepository } from '../../src/repositories/eventRepository';
import { ConflictError, NotFoundError } from '../../src/errors/AppError';

function createMockEventRepo(): EventRepository {
  return {
    create: vi.fn(),
    findById: vi.fn(),
    findByCode: vi.fn(),
    findUpcoming: vi.fn(),
    search: vi.fn(),
    update: vi.fn(),
    updateStatus: vi.fn(),
    addSeats: vi.fn(),
    delete: vi.fn(),
    changeOwner: vi.fn(),
    hasBookings: vi.fn(),
  };
}

function makeEventRecord(overrides: Partial<EventRecord> = {}): EventRecord {
  const now = new Date('2026-12-11T10:00:00.000Z');
  return {
    id: 'evt-1',
    code: 'CONF-2027',
    name: 'Tech Summit',
    venue: 'Grand Hall',
    category: 'conference',
    dateTime: new Date('2027-02-15T18:00:00.000Z'),
    ticketPrice: 2500,
    currency: 'INR',
    seatsAvailable: 100,
    totalSeats: 100,
    description: null,
    imageUrl: null,
    status: 'PUBLISHED',
    ownerId: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('EventService (CRUD)', () => {
  let eventRepo: ReturnType<typeof createMockEventRepo>;
  let eventService: EventService;

  beforeEach(() => {
    eventRepo = createMockEventRepo();
    eventService = new EventService(eventRepo, {
      now: () => new Date('2026-12-11T12:00:00.000Z'),
    });
  });

  describe('createEvent', () => {
    it('creates a new event when code is unique', async () => {
      const created = makeEventRecord();
      vi.mocked(eventRepo.findByCode).mockResolvedValue(null);
      vi.mocked(eventRepo.create).mockResolvedValue(created);

      const result = await eventService.createEvent({
        code: 'CONF-2027',
        name: 'Tech Summit',
        venue: 'Grand Hall',
        category: 'conference',
        dateTime: new Date('2027-02-15T18:00:00.000Z'),
        ticketPrice: 2500,
        seatsAvailable: 100,
      });

      expect(eventRepo.findByCode).toHaveBeenCalledWith('CONF-2027');
      expect(eventRepo.create).toHaveBeenCalledTimes(1);
      expect(result).toEqual(created);
    });

    it('throws ConflictError when event code already exists', async () => {
      vi.mocked(eventRepo.findByCode).mockResolvedValue(makeEventRecord());

      await expect(
        eventService.createEvent({
          code: 'CONF-2027',
          name: 'Duplicate Event',
          venue: 'Other Hall',
          category: 'conference',
          dateTime: new Date('2027-03-01T18:00:00.000Z'),
          ticketPrice: 1000,
          seatsAvailable: 50,
        }),
      ).rejects.toBeInstanceOf(ConflictError);
      expect(eventRepo.create).not.toHaveBeenCalled();
    });
  });

  describe('updateEvent', () => {
    it('propagates NotFoundError when event does not exist', async () => {
      vi.mocked(eventRepo.update).mockRejectedValue(new NotFoundError('Event not found'));

      await expect(
        eventService.updateEvent('missing-id', { name: 'Updated' }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('allows updating an event while keeping its own code', async () => {
      const updated = makeEventRecord({ id: 'evt-1', code: 'CONF-2027', name: 'Updated Summit' });
      vi.mocked(eventRepo.update).mockResolvedValue(updated);

      const result = await eventService.updateEvent('evt-1', {
        code: 'CONF-2027',
        name: 'Updated Summit',
      });

      expect(result.name).toBe('Updated Summit');
      expect(eventRepo.update).toHaveBeenCalledWith(
        'evt-1',
        { code: 'CONF-2027', name: 'Updated Summit' },
        { guard: expect.any(Function) },
      );
    });

    it('propagates ConflictError when updating code to one used by another event', async () => {
      vi.mocked(eventRepo.update).mockRejectedValue(
        new ConflictError('Event code already exists', 'EVENT_CODE_TAKEN'),
      );

      await expect(eventService.updateEvent('evt-1', { code: 'ROCK-2027' })).rejects.toBeInstanceOf(
        ConflictError,
      );
    });

    it('updates an event when changing to an unused code', async () => {
      const updated = makeEventRecord({ id: 'evt-1', code: 'CONF-NEW' });
      vi.mocked(eventRepo.update).mockResolvedValue(updated);

      const result = await eventService.updateEvent('evt-1', { code: 'CONF-NEW' });

      expect(result.code).toBe('CONF-NEW');
    });
  });

  describe('deleteEvent', () => {
    it('propagates NotFoundError when event does not exist', async () => {
      vi.mocked(eventRepo.delete).mockRejectedValue(new NotFoundError('Event not found'));

      await expect(eventService.deleteEvent('missing-id')).rejects.toBeInstanceOf(NotFoundError);
    });

    it('propagates ConflictError when bookings exist for the event', async () => {
      vi.mocked(eventRepo.delete).mockRejectedValue(
        new ConflictError('Cannot delete an event that has existing bookings', 'EVENT_HAS_BOOKINGS'),
      );

      await expect(eventService.deleteEvent('evt-1')).rejects.toBeInstanceOf(ConflictError);
    });

    it('deletes event via repository with guard', async () => {
      vi.mocked(eventRepo.delete).mockResolvedValue(undefined);

      await eventService.deleteEvent('evt-1');

      expect(eventRepo.delete).toHaveBeenCalledWith('evt-1', { guard: expect.any(Function) });
    });
  });

  describe('listUpcomingEvents', () => {
    it('queries repository using injected clock.now() and page request', async () => {
      const upcoming = { items: [makeEventRecord({ id: 'evt-upcoming' })], total: 1 };
      vi.mocked(eventRepo.findUpcoming).mockResolvedValue(upcoming);

      const page = { page: 1, pageSize: 20 };
      const result = await eventService.listUpcomingEvents(page);

      expect(eventRepo.findUpcoming).toHaveBeenCalledWith(
        new Date('2026-12-11T12:00:00.000Z'),
        page,
        {},
      );
      expect(result).toEqual(upcoming);
    });
  });

  describe('searchEvents', () => {
    it('forwards search filters and page request to repository', async () => {
      const matched = { items: [makeEventRecord({ id: 'evt-match' })], total: 1 };
      vi.mocked(eventRepo.search).mockResolvedValue(matched);

      const filters = {
        name: 'Summit',
        category: 'conference' as const,
        minPrice: 1000,
        maxPrice: 5000,
      };
      const page = { page: 1, pageSize: 20 };
      const result = await eventService.searchEvents(filters, page);

      expect(eventRepo.search).toHaveBeenCalledWith(filters, page, {});
      expect(result).toEqual(matched);
    });
  });

  describe('addSeats', () => {
    it('increments seats for an existing event', async () => {
      const updated = makeEventRecord({ id: 'evt-1', seatsAvailable: 125, totalSeats: 125 });
      vi.mocked(eventRepo.addSeats).mockResolvedValue(updated);

      const result = await eventService.addSeats('evt-1', 25);

      expect(eventRepo.addSeats).toHaveBeenCalledWith('evt-1', 25, {
        guard: expect.any(Function),
      });
      expect(result.seatsAvailable).toBe(125);
    });

    it('propagates NotFoundError when event does not exist', async () => {
      vi.mocked(eventRepo.addSeats).mockRejectedValue(new NotFoundError('Event not found'));

      await expect(eventService.addSeats('missing', 10)).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});
