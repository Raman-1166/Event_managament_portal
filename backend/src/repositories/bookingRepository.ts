import type { PrismaClient } from '@prisma/client';
import { NotFoundError, ValidationError } from '../errors/AppError';

export interface BookingRecord {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  totalPrice: number;
  bookedAt: Date;
  status: string;
  cancelledAt: Date | null;
}

export interface BookTicketsParams {
  userId: string;
  eventId: string;
  tickets: number;
  now: Date;
}

export interface BookingRepository {
  bookTicketsAtomically(params: BookTicketsParams): Promise<BookingRecord>;
}

function isRetryableSqliteConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const code = (error as { code?: unknown }).code;
  const message = (error as { message?: unknown }).message;
  return (
    code === 'P2034' ||
    (typeof message === 'string' &&
      (message.includes('SQLITE_BUSY') ||
        message.includes('database is locked') ||
        message.includes('Transaction failed due to a write conflict')))
  );
}

async function runWithRetry<T>(operation: () => Promise<T>, maxAttempts = 6): Promise<T> {
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxAttempts || !isRetryableSqliteConflict(error)) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 10 * attempt));
    }
  }
}

export class PrismaBookingRepository implements BookingRepository {
  constructor(private readonly prisma: PrismaClient) {}

  bookTicketsAtomically({
    userId,
    eventId,
    tickets,
    now,
  }: BookTicketsParams): Promise<BookingRecord> {
    return runWithRetry(() =>
      this.prisma.$transaction(async (tx) => {
        // Conditional update runs first to acquire the write lock and prevent overselling.
        const updated = await tx.event.updateMany({
          where: {
            id: eventId,
            dateTime: { gt: now },
            seatsAvailable: { gte: tickets },
          },
          data: {
            seatsAvailable: { decrement: tickets },
          },
        });

        if (updated.count === 0) {
          const event = await tx.event.findUnique({ where: { id: eventId } });
          if (!event) {
            throw new NotFoundError('Event not found');
          }
          if (event.dateTime <= now) {
            throw new ValidationError('Cannot book tickets for an event that has already started');
          }
          throw new ValidationError('Not enough seats available');
        }

        const event = await tx.event.findUniqueOrThrow({ where: { id: eventId } });

        return tx.booking.create({
          data: {
            userId,
            eventId,
            tickets,
            totalPrice: event.ticketPrice * tickets,
            bookedAt: now,
            status: 'CONFIRMED',
          },
        });
      }),
    );
  }
}
