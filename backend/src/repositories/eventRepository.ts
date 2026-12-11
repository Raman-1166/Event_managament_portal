import type { PrismaClient } from '@prisma/client';
import type { EventCategory } from '../types/domain';

export interface EventRecord {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: string;
  dateTime: Date;
  ticketPrice: number;
  seatsAvailable: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateEventData {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  dateTime: Date;
  ticketPrice: number;
  seatsAvailable: number;
}

export type UpdateEventData = Partial<CreateEventData>;

export interface EventRepository {
  create(data: CreateEventData): Promise<EventRecord>;
  findById(id: string): Promise<EventRecord | null>;
  findByCode(code: string): Promise<EventRecord | null>;
  update(id: string, data: UpdateEventData): Promise<EventRecord>;
  delete(id: string): Promise<void>;
  hasBookings(eventId: string): Promise<boolean>;
}

export class PrismaEventRepository implements EventRepository {
  constructor(private readonly prisma: PrismaClient) {}

  create(data: CreateEventData): Promise<EventRecord> {
    return this.prisma.event.create({ data });
  }

  findById(id: string): Promise<EventRecord | null> {
    return this.prisma.event.findUnique({ where: { id } });
  }

  findByCode(code: string): Promise<EventRecord | null> {
    return this.prisma.event.findUnique({ where: { code } });
  }

  update(id: string, data: UpdateEventData): Promise<EventRecord> {
    return this.prisma.event.update({ where: { id }, data });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.event.delete({ where: { id } });
  }

  async hasBookings(eventId: string): Promise<boolean> {
    const count = await this.prisma.booking.count({ where: { eventId } });
    return count > 0;
  }
}
