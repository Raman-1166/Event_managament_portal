import type { Prisma, PrismaClient } from '@prisma/client';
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

export interface EventSearchFilters {
  name?: string;
  venue?: string;
  category?: EventCategory;
  dateFrom?: Date;
  dateTo?: Date;
  minPrice?: number;
  maxPrice?: number;
}

export interface EventRepository {
  create(data: CreateEventData): Promise<EventRecord>;
  findById(id: string): Promise<EventRecord | null>;
  findByCode(code: string): Promise<EventRecord | null>;
  findUpcoming(now: Date): Promise<EventRecord[]>;
  search(filters: EventSearchFilters): Promise<EventRecord[]>;
  update(id: string, data: UpdateEventData): Promise<EventRecord>;
  addSeats(id: string, seats: number): Promise<EventRecord>;
  delete(id: string): Promise<void>;
  hasBookings(eventId: string): Promise<boolean>;
}

function buildRangeFilter<T>(min?: T, max?: T): { gte?: T; lte?: T } | undefined {
  if (min === undefined && max === undefined) {
    return undefined;
  }
  return {
    ...(min !== undefined ? { gte: min } : {}),
    ...(max !== undefined ? { lte: max } : {}),
  };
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

  findUpcoming(now: Date): Promise<EventRecord[]> {
    return this.prisma.event.findMany({
      where: { dateTime: { gt: now } },
      orderBy: { dateTime: 'asc' },
    });
  }

  search(filters: EventSearchFilters): Promise<EventRecord[]> {
    const where: Prisma.EventWhereInput = {
      ...(filters.name ? { name: { contains: filters.name } } : {}),
      ...(filters.venue ? { venue: { contains: filters.venue } } : {}),
      ...(filters.category ? { category: filters.category } : {}),
    };

    const dateRange = buildRangeFilter(filters.dateFrom, filters.dateTo);
    if (dateRange) {
      where.dateTime = dateRange;
    }

    const priceRange = buildRangeFilter(filters.minPrice, filters.maxPrice);
    if (priceRange) {
      where.ticketPrice = priceRange;
    }

    return this.prisma.event.findMany({
      where,
      orderBy: { dateTime: 'asc' },
    });
  }

  update(id: string, data: UpdateEventData): Promise<EventRecord> {
    return this.prisma.event.update({ where: { id }, data });
  }

  addSeats(id: string, seats: number): Promise<EventRecord> {
    return this.prisma.event.update({
      where: { id },
      data: { seatsAvailable: { increment: seats } },
    });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.event.delete({ where: { id } });
  }

  async hasBookings(eventId: string): Promise<boolean> {
    const count = await this.prisma.booking.count({ where: { eventId } });
    return count > 0;
  }
}
