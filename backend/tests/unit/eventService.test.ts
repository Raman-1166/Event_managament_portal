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
    addSeats: vi.fn(),
    delete: vi.fn(),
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
    seatsAvailable: 100,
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
    it('throws NotFoundError when event does not exist', async () => {
      vi.mocked(eventRepo.findById).mockResolvedValue(null);

      await expect(
        eventService.updateEvent('missing-id', { name: 'Updated' }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('allows updating an event while keeping its own code', async () => {
      const existing = makeEventRecord({ id: 'evt-1', code: 'CONF-2027' });
      const updated = makeEventRecord({ id: 'evt-1', code: 'CONF-2027', name: 'Updated Summit' });
      vi.mocked(eventRepo.findById).mockResolvedValue(existing);
      vi.mocked(eventRepo.findByCode).mockResolvedValue(existing);
      vi.mocked(eventRepo.update).mockResolvedValue(updated);

      const result = await eventService.updateEvent('evt-1', {
        code: 'CONF-2027',
        name: 'Updated Summit',
      });

      expect(result.name).toBe('Updated Summit');
      expect(eventRepo.update).toHaveBeenCalledWith('evt-1', {
        code: 'CONF-2027',
        name: 'Updated Summit',
      });
    });

    it('throws ConflictError when updating code to one used by another event', async () => {
      const existing = makeEventRecord({ id: 'evt-1', code: 'CONF-2027' });
      const other = makeEventRecord({ id: 'evt-2', code: 'ROCK-2027' });
      vi.mocked(eventRepo.findById).mockResolvedValue(existing);
      vi.mocked(eventRepo.findByCode).mockResolvedValue(other);

      await expect(eventService.updateEvent('evt-1', { code: 'ROCK-2027' })).rejects.toBeInstanceOf(
        ConflictError,
      );
      expect(eventRepo.update).not.toHaveBeenCalled();
    });

    it('updates an event when changing to an unused code', async () => {
      const existing = makeEventRecord({ id: 'evt-1', code: 'CONF-2027' });
      const updated = makeEventRecord({ id: 'evt-1', code: 'CONF-NEW' });
      vi.mocked(eventRepo.findById).mockResolvedValue(existing);
      vi.mocked(eventRepo.findByCode).mockResolvedValue(null);
      vi.mocked(eventRepo.update).mockResolvedValue(updated);

      const result = await eventService.updateEvent('evt-1', { code: 'CONF-NEW' });

      expect(result.code).toBe('CONF-NEW');
    });
  });

  describe('deleteEvent', () => {
    it('throws NotFoundError when event does not exist', async () => {
      vi.mocked(eventRepo.findById).mockResolvedValue(null);

      await expect(eventService.deleteEvent('missing-id')).rejects.toBeInstanceOf(NotFoundError);
    });

    it('throws ConflictError when bookings exist for the event', async () => {
      vi.mocked(eventRepo.findById).mockResolvedValue(makeEventRecord({ id: 'evt-1' }));
      vi.mocked(eventRepo.hasBookings).mockResolvedValue(true);

      await expect(eventService.deleteEvent('evt-1')).rejects.toBeInstanceOf(ConflictError);
      expect(eventRepo.delete).not.toHaveBeenCalled();
    });

    it('deletes event when it exists and has no bookings', async () => {
      vi.mocked(eventRepo.findById).mockResolvedValue(makeEventRecord({ id: 'evt-1' }));
      vi.mocked(eventRepo.hasBookings).mockResolvedValue(false);
      vi.mocked(eventRepo.delete).mockResolvedValue(undefined);

      await eventService.deleteEvent('evt-1');

      expect(eventRepo.delete).toHaveBeenCalledWith('evt-1');
    });
  });

  describe('listUpcomingEvents', () => {
    it('queries repository using injected clock.now()', async () => {
      const upcoming = [makeEventRecord({ id: 'evt-upcoming' })];
      vi.mocked(eventRepo.findUpcoming).mockResolvedValue(upcoming);

      const result = await eventService.listUpcomingEvents();

      expect(eventRepo.findUpcoming).toHaveBeenCalledWith(new Date('2026-12-11T12:00:00.000Z'));
      expect(result).toEqual(upcoming);
    });
  });

  describe('searchEvents', () => {
    it('forwards search filters to repository', async () => {
      const matched = [makeEventRecord({ id: 'evt-match' })];
      vi.mocked(eventRepo.search).mockResolvedValue(matched);

      const filters = {
        name: 'Summit',
        category: 'conference' as const,
        minPrice: 1000,
        maxPrice: 5000,
      };
      const result = await eventService.searchEvents(filters);

      expect(eventRepo.search).toHaveBeenCalledWith(filters);
      expect(result).toEqual(matched);
    });
  });

  describe('addSeats', () => {
    it('increments seats for an existing event', async () => {
      const updated = makeEventRecord({ id: 'evt-1', seatsAvailable: 125 });
      vi.mocked(eventRepo.findById).mockResolvedValue(makeEventRecord({ id: 'evt-1' }));
      vi.mocked(eventRepo.addSeats).mockResolvedValue(updated);

      const result = await eventService.addSeats('evt-1', 25);

      expect(eventRepo.addSeats).toHaveBeenCalledWith('evt-1', 25);
      expect(result.seatsAvailable).toBe(125);
    });

    it('throws NotFoundError when event does not exist', async () => {
      vi.mocked(eventRepo.findById).mockResolvedValue(null);

      await expect(eventService.addSeats('missing', 10)).rejects.toBeInstanceOf(NotFoundError);
      expect(eventRepo.addSeats).not.toHaveBeenCalled();
    });
  });
});
