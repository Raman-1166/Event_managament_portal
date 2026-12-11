import { ConflictError, NotFoundError } from '../errors/AppError';
import type {
  CreateEventData,
  EventRecord,
  EventRepository,
  UpdateEventData,
} from '../repositories/eventRepository';

export class EventService {
  constructor(private readonly eventRepo: EventRepository) {}

  async createEvent(data: CreateEventData): Promise<EventRecord> {
    const code = data.code.trim();
    const existing = await this.eventRepo.findByCode(code);
    if (existing) {
      throw new ConflictError(`Event code "${code}" is already in use`);
    }

    return this.eventRepo.create({
      ...data,
      code,
      name: data.name.trim(),
      venue: data.venue.trim(),
    });
  }

  async updateEvent(id: string, data: UpdateEventData): Promise<EventRecord> {
    const existing = await this.eventRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Event not found');
    }

    const nextData: UpdateEventData = { ...data };
    if (data.code !== undefined) {
      const code = data.code.trim();
      const eventWithCode = await this.eventRepo.findByCode(code);
      if (eventWithCode && eventWithCode.id !== id) {
        throw new ConflictError(`Event code "${code}" is already in use`);
      }
      nextData.code = code;
    }

    if (data.name !== undefined) {
      nextData.name = data.name.trim();
    }
    if (data.venue !== undefined) {
      nextData.venue = data.venue.trim();
    }

    return this.eventRepo.update(id, nextData);
  }

  async deleteEvent(id: string): Promise<void> {
    const existing = await this.eventRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Event not found');
    }

    // Block deletion when bookings exist to preserve booking history and totalPrice snapshots.
    const bookingsExist = await this.eventRepo.hasBookings(id);
    if (bookingsExist) {
      throw new ConflictError('Cannot delete an event that has existing bookings');
    }

    await this.eventRepo.delete(id);
  }
}
