import type { Prisma, PrismaClient } from '@prisma/client';
import {
  DEFAULT_CANCELLATION_CUTOFF_MS,
  MAX_TICKETS_PER_BOOKING,
  cancellationDeadline,
  describeCutoff,
} from '../config/bookingRules';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors/AppError';
import { IdempotencyKeyMismatchError, fingerprintBookingRequest } from '../utils/idempotency';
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
  /** Currency of ticketPrice and of the booking's totalPrice. */
  currency: string;
  /** Poster for the booking list. */
  imageUrl: string | null;
  /** DRAFT | PUBLISHED | COMPLETED. */
  status: string;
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
  /** Cancellation closes this many ms before the event starts. Default 24 h; 0 = until the start. */
  cutoffMs?: number;
}

export interface IdempotentBookTicketsParams extends BookTicketsParams {
  /** Client-chosen Idempotency-Key, unique per booking attempt; scoped to the user. */
  idempotencyKey: string;
  /** Until when a retry with this key replays the booking instead of booking again. */
  keyExpiresAt: Date;
}

export interface IdempotentBookingResult {
  booking: BookingRecord;
  /** true = an earlier request with the same key already booked; nothing new was booked now. */
  replayed: boolean;
}

export interface BookingRepository {
  bookTicketsAtomically(params: BookTicketsParams): Promise<BookingRecord>;
  bookTicketsIdempotent(params: IdempotentBookTicketsParams): Promise<IdempotentBookingResult>;
  findByUserId(userId: string): Promise<BookingWithEvent[]>;
  cancelBookingAtomically(params: CancelBookingParams): Promise<BookingWithEvent>;
}

/** Prisma `Int` is a signed 32-bit integer; a larger total fails with P2023 (a 500) at write time. */
const MAX_INT32 = 2_147_483_647;

/** Defense-in-depth: a negative count that slipped past the Zod schema would ADD seats. */
function assertValidTicketCount(tickets: number): void {
  if (!Number.isSafeInteger(tickets) || tickets < 1) {
    throw new ValidationError('Tickets must be a positive whole number');
  }
  if (tickets > MAX_TICKETS_PER_BOOKING) {
    throw new ValidationError(`You can book at most ${MAX_TICKETS_PER_BOOKING} tickets per booking`);
  }
}

/** P2002 = unique constraint violation (here: the (userId, key) primary key of IdempotencyKey). */
function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002';
}

const eventSummarySelect = {
  id: true,
  code: true,
  name: true,
  venue: true,
  category: true,
  dateTime: true,
  ticketPrice: true,
  currency: true,
  imageUrl: true,
  status: true,
} as const;

function assertBookingCancellable(
  booking: BookingWithEvent | null,
  userId: string,
  now: Date,
  cutoffMs: number,
): asserts booking is BookingWithEvent {
  if (!booking) {
    throw new NotFoundError('Booking not found');
  }
  if (booking.userId !== userId) {
    throw new ForbiddenError('You can only cancel your own bookings');
  }
  if (booking.status === 'CANCELLED') {
    throw new ConflictError('Booking is already cancelled', 'BOOKING_ALREADY_CANCELLED');
  }
  if (booking.event.dateTime <= now) {
    throw new ValidationError('Cannot cancel booking after the event has started');
  }
  const deadline = cancellationDeadline(booking.event.dateTime, cutoffMs);
  if (now >= deadline) {
    throw new ValidationError(
      `Bookings can only be cancelled until ${describeCutoff(cutoffMs)} before the event starts (deadline ${deadline.toISOString()})`,
    );
  }
}

/**
 * The booking itself, inside the caller's transaction. Any throw rolls the seat decrement back.
 * Only PUBLISHED, not-yet-started events are bookable.
 */
async function reserveSeats(
  tx: Prisma.TransactionClient,
  { userId, eventId, tickets, now }: BookTicketsParams,
): Promise<BookingRecord> {
  // Conditional update runs first to acquire the write lock and prevent overselling.
  const updated = await tx.event.updateMany({
    where: {
      id: eventId,
      status: 'PUBLISHED',
      dateTime: { gt: now },
      seatsAvailable: { gte: tickets },
    },
    data: {
      seatsAvailable: { decrement: tickets },
    },
  });

  if (updated.count === 0) {
    const event = await tx.event.findUnique({ where: { id: eventId } });
    if (!event || event.status === 'DRAFT') {
      // A draft is invisible to users: same answer as an unknown id.
      throw new NotFoundError('Event not found');
    }
    if (event.dateTime <= now) {
      throw new ValidationError('Cannot book tickets for an event that has already started');
    }
    if (event.status !== 'PUBLISHED') {
      throw new ValidationError('This event is not open for booking');
    }
    throw new ValidationError('Not enough seats available');
  }

  const event = await tx.event.findUniqueOrThrow({ where: { id: eventId } });
  const totalPrice = event.ticketPrice * tickets;
  if (totalPrice > MAX_INT32) {
    // Throwing inside the transaction also rolls back the seat decrement above.
    throw new ValidationError('Booking total exceeds the maximum supported amount');
  }

  return tx.booking.create({
    data: {
      userId,
      eventId,
      tickets,
      totalPrice,
      bookedAt: now,
      status: 'CONFIRMED',
    },
  });
}

export class PrismaBookingRepository implements BookingRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async bookTicketsAtomically(params: BookTicketsParams): Promise<BookingRecord> {
    assertValidTicketCount(params.tickets);
    return runWithSqliteRetry(() => this.prisma.$transaction((tx) => reserveSeats(tx, params)));
  }

  /**
   * Booking with an Idempotency-Key: a retry of the same request returns the booking the first request
   * made instead of booking again. The key row is written in the SAME transaction as the booking, so a
   * key never exists without its booking (a failed attempt leaves no key and can simply be retried).
   */
  async bookTicketsIdempotent(params: IdempotentBookTicketsParams): Promise<IdempotentBookingResult> {
    const { userId, eventId, tickets, now, idempotencyKey: key, keyExpiresAt } = params;
    assertValidTicketCount(tickets);
    const requestHash = fingerprintBookingRequest(eventId, tickets);

    const earlier = await this.findReplay(userId, key, requestHash, now);
    if (earlier) {
      return { booking: earlier, replayed: true };
    }

    let booking: BookingRecord;
    try {
      booking = await runWithSqliteRetry(() =>
        this.prisma.$transaction(async (tx) => {
          const created = await reserveSeats(tx, { userId, eventId, tickets, now });
          // An expired row with the same key protects nothing any more; replace it.
          await tx.idempotencyKey.deleteMany({ where: { userId, key, expiresAt: { lte: now } } });
          await tx.idempotencyKey.create({
            data: { userId, key, requestHash, bookingId: created.id, createdAt: now, expiresAt: keyExpiresAt },
          });
          return created;
        }),
      );
    } catch (error) {
      // A concurrent request with the same key committed first: the (userId, key) primary key rejected
      // ours and rolled our transaction back (seat decrement included). Answer with the winner's booking.
      if (isUniqueViolation(error)) {
        const winner = await this.findReplay(userId, key, requestHash, now);
        if (winner) {
          return { booking: winner, replayed: true };
        }
      }
      throw error;
    }

    // Housekeeping outside the booking transaction (best effort: the booking is already committed).
    await this.prisma.idempotencyKey.deleteMany({ where: { expiresAt: { lte: now } } }).catch(() => undefined);
    return { booking, replayed: false };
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
    cutoffMs = DEFAULT_CANCELLATION_CUTOFF_MS,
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

        assertBookingCancellable(booking, userId, now, cutoffMs);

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
          throw new ConflictError('Booking is already cancelled', 'BOOKING_ALREADY_CANCELLED');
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

  /** The booking an earlier request with this key made; null if the key is unknown or expired. */
  private async findReplay(
    userId: string,
    key: string,
    requestHash: string,
    now: Date,
  ): Promise<BookingRecord | null> {
    const row = await this.prisma.idempotencyKey.findUnique({
      where: { userId_key: { userId, key } },
      include: { booking: true },
    });
    if (!row || row.expiresAt <= now) {
      return null;
    }
    if (row.requestHash !== requestHash) {
      throw new IdempotencyKeyMismatchError();
    }
    return row.booking;
  }
}
