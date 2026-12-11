import type { PrismaClient } from '@prisma/client';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors/AppError';
import { runWithSqliteRetry } from '../utils/prismaTransaction';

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

export interface EventSummary {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: string;
  dateTime: Date;
  ticketPrice: number;
}

export interface BookingWithEvent extends BookingRecord {
  event: EventSummary;
}

export interface BookTicketsParams {
  userId: string;
  eventId: string;
  tickets: number;
  now: Date;
}

export interface CancelBookingParams {
  userId: string;
  bookingId: string;
  now: Date;
}

export interface BookingRepository {
  bookTicketsAtomically(params: BookTicketsParams): Promise<BookingRecord>;
  findByUserId(userId: string): Promise<BookingWithEvent[]>;
  cancelBookingAtomically(params: CancelBookingParams): Promise<BookingWithEvent>;
}

const eventSummarySelect = {
  id: true,
  code: true,
  name: true,
  venue: true,
  category: true,
  dateTime: true,
  ticketPrice: true,
} as const;

function assertBookingCancellable(
  booking: BookingWithEvent | null,
  userId: string,
  now: Date,
): asserts booking is BookingWithEvent {
  if (!booking) {
    throw new NotFoundError('Booking not found');
  }
  if (booking.userId !== userId) {
    throw new ForbiddenError('You can only cancel your own bookings');
  }
  if (booking.status === 'CANCELLED') {
    throw new ConflictError('Booking is already cancelled');
  }
  if (booking.event.dateTime <= now) {
    throw new ValidationError('Cannot cancel booking after the event has started');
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
    return runWithSqliteRetry(() =>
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

  findByUserId(userId: string): Promise<BookingWithEvent[]> {
    return this.prisma.booking.findMany({
      where: { userId },
      orderBy: { bookedAt: 'desc' },
      include: {
        event: {
          select: eventSummarySelect,
        },
      },
    });
  }

  cancelBookingAtomically({
    userId,
    bookingId,
    now,
  }: CancelBookingParams): Promise<BookingWithEvent> {
    return runWithSqliteRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const booking = await tx.booking.findUnique({
          where: { id: bookingId },
          include: {
            event: {
              select: eventSummarySelect,
            },
          },
        });

        assertBookingCancellable(booking, userId, now);

        const updated = await tx.booking.updateMany({
          where: {
            id: bookingId,
            userId,
            status: 'CONFIRMED',
          },
          data: {
            status: 'CANCELLED',
            cancelledAt: now,
          },
        });

        if (updated.count === 0) {
          throw new ConflictError('Booking is already cancelled');
        }

        await tx.event.update({
          where: { id: booking.eventId },
          data: { seatsAvailable: { increment: booking.tickets } },
        });

        return tx.booking.findUniqueOrThrow({
          where: { id: bookingId },
          include: {
            event: {
              select: eventSummarySelect,
            },
          },
        });
      }),
    );
  }
}
