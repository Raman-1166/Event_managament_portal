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
    const code = await this.ensureUniqueCode(data.code);

    return this.eventRepo.create({
      ...data,
      code,
      name: data.name.trim(),
      venue: data.venue.trim(),
    });
  }

  async updateEvent(id: string, data: UpdateEventData): Promise<EventRecord> {
    await this.requireEventById(id);

    const nextData: UpdateEventData = { ...data };
    if (data.code !== undefined) {
      nextData.code = await this.ensureUniqueCode(data.code, id);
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
    await this.requireEventById(id);

    // Block deletion when bookings exist to preserve booking history and totalPrice snapshots.
    const bookingsExist = await this.eventRepo.hasBookings(id);
    if (bookingsExist) {
      throw new ConflictError('Cannot delete an event that has existing bookings');
    }

    await this.eventRepo.delete(id);
  }

  private async requireEventById(id: string): Promise<EventRecord> {
    const existing = await this.eventRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Event not found');
    }
    return existing;
  }

  private async ensureUniqueCode(rawCode: string, excludeEventId?: string): Promise<string> {
    const code = rawCode.trim();
    const existing = await this.eventRepo.findByCode(code);
    if (existing && existing.id !== excludeEventId) {
      throw new ConflictError(`Event code "${code}" is already in use`);
    }
    return code;
  }
}
