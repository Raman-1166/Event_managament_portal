import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { toApiError, type ApiError } from '../api/errors';
import { bookTickets, type BookingOutcome } from '../api/events';
import type { EventDto } from '../api/types';
import { getBookability, MAX_TICKETS_PER_BOOKING, type ClosedReason } from '../lib/booking';
import { useNow } from '../lib/clock';
import { bookingRef, formatMoney, humanizeTimestamps, pluralize } from '../lib/format';
import { createIdempotencyKey } from '../lib/idempotency';
import { Icon } from './Icon';
import { Alert } from './ui/Alert';
import { Button, ButtonLink } from './ui/Button';
import { Spinner } from './ui/Spinner';
import { TicketStepper } from './TicketStepper';

const CLOSED: Record<ClosedReason, { title: string; text: string }> = {
  'sold-out': { title: 'Sold out', text: 'All seats for this event have been booked.' },
  started: { title: 'Booking closed', text: 'This event has already started.' },
  ended: { title: 'Booking closed', text: 'This event has ended.' },
  'not-open': { title: 'Not open yet', text: 'This event isn’t open for booking yet.' },
};

interface BookingPanelProps {
  event: EventDto;
  /** Called when seats may have changed (after a booking, or a refusal): the page refetches the event. */
  onSeatsChanged: () => void;
}

export function BookingPanel({ event, onSeatsChanged }: BookingPanelProps) {
  const headingId = useId();
  const now = useNow();
  const bookability = getBookability(event, now);
  const maxTickets = bookability.bookable ? bookability.maxTickets : 1;

  const [tickets, setTickets] = useState(1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [outcome, setOutcome] = useState<BookingOutcome | null>(null);
  const confirmationRef = useRef<HTMLHeadingElement>(null);
  const inFlight = useRef(false);
  /**
   * The Idempotency-Key of the current attempt. It survives a retry after an unknown outcome
   * (network error, timeout, 5xx) so the server can't create the booking twice, and is dropped after
   * a success, a definitive refusal, or a change of ticket count (a different request).
   */
  const attemptKey = useRef<{ key: string; tickets: number } | null>(null);

  const count = Math.min(tickets, maxTickets); // seats may have dropped since the count was chosen
  const seatsText =
    event.seatsAvailable > 0
      ? `${event.seatsAvailable} of ${event.totalSeats} seats left`
      : 'Sold out';
  const soldShare = event.totalSeats > 0 ? 1 - event.seatsAvailable / event.totalSeats : 1;

  useEffect(() => {
    if (outcome) confirmationRef.current?.focus();
  }, [outcome]);

  function changeTickets(next: number) {
    setTickets(next);
    setError(null);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current || !bookability.bookable) return;
    inFlight.current = true;
    if (attemptKey.current?.tickets !== count) {
      attemptKey.current = { key: createIdempotencyKey(), tickets: count };
    }
    setPending(true);
    setError(null);
    try {
      const result = await bookTickets(event.id, count, attemptKey.current.key);
      attemptKey.current = null;
      setOutcome(result);
      onSeatsChanged();
    } catch (err) {
      const apiError = toApiError(err);
      if (!apiError.outcomeUnknown) {
        attemptKey.current = null;
        onSeatsChanged();
      }
      setError(apiError);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function bookMore() {
    setOutcome(null);
    setTickets(1);
    setError(null);
  }

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-card border border-line bg-surface p-6 shadow-card lg:sticky lg:top-24"
    >
      <h2 id={headingId} className="font-display text-xl font-semibold text-ink">
        Book tickets
      </h2>

      <p className="mt-3 flex items-baseline gap-2">
        <span className="font-display text-[2.1rem] leading-none font-semibold text-ink">
          {formatMoney(event.ticketPrice, event.currency)}
        </span>
        {event.ticketPrice > 0 ? <span className="text-sm text-muted">per ticket</span> : null}
      </p>

      <div className="mt-4">
        <p
          className={`text-sm font-medium ${event.seatsAvailable > 0 ? 'text-ink' : 'text-danger'}`}
        >
          {seatsText}
        </p>
        <div aria-hidden="true" className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken">
          <div
            className="h-full rounded-full bg-accent"
            style={{ width: `${Math.round(soldShare * 100)}%` }}
          />
        </div>
      </div>

      <div className="mt-6 border-t border-line pt-6">
        {outcome ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <span className="inline-flex size-10 items-center justify-center rounded-full bg-success-soft text-success">
                <Icon name="check" className="size-5" />
              </span>
              <h3
                ref={confirmationRef}
                tabIndex={-1}
                className="font-display text-2xl font-semibold text-ink focus:outline-none"
              >
                You’re going!
              </h3>
            </div>
            <p className="text-ink">
              {pluralize(outcome.booking.tickets, 'ticket')} confirmed for {event.name}.
            </p>
            <dl className="grid grid-cols-2 gap-3 rounded-control bg-sunken p-4 text-sm">
              <div>
                <dt className="text-muted">Booking ref</dt>
                <dd className="font-mono text-base font-semibold tracking-wider text-ink">
                  {bookingRef(outcome.booking.id)}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Total</dt>
                <dd className="text-base font-semibold text-ink">
                  {formatMoney(outcome.booking.totalPrice, event.currency)}
                </dd>
              </div>
            </dl>
            {outcome.replayed ? (
              <p className="text-sm text-muted">
                We had already received this booking, so no duplicate was created.
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2 pt-1">
              <ButtonLink to={`/bookings#booking-${outcome.booking.id}`}>
                View my bookings
              </ButtonLink>
              {bookability.bookable ? (
                <Button variant="secondary" onClick={bookMore}>
                  Book more tickets
                </Button>
              ) : null}
            </div>
          </div>
        ) : bookability.bookable ? (
          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            <TicketStepper
              value={count}
              max={maxTickets}
              onChange={changeTickets}
              disabled={pending}
              hint={
                maxTickets < MAX_TICKETS_PER_BOOKING
                  ? `Up to ${maxTickets}: only ${pluralize(event.seatsAvailable, 'seat')} left.`
                  : `Up to ${MAX_TICKETS_PER_BOOKING} per booking.`
              }
            />
            <dl className="flex items-baseline justify-between">
              <dt className="text-sm font-medium text-muted">Total</dt>
              <dd className="font-display text-2xl font-semibold text-ink">
                {formatMoney(event.ticketPrice * count, event.currency)}
              </dd>
            </dl>
            {error ? (
              <Alert tone="error">
                {humanizeTimestamps(error.message)}
                {error.outcomeUnknown
                  ? ' Your booking may not have gone through. It’s safe to try again: you won’t be booked twice.'
                  : ''}
              </Alert>
            ) : null}
            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? (
                <>
                  <Spinner />
                  Booking…
                </>
              ) : (
                <>
                  <Icon name="ticket" className="size-5" />
                  {`Book ${pluralize(count, 'ticket')}`}
                </>
              )}
            </Button>
          </form>
        ) : (
          <div className="rounded-control bg-sunken p-4">
            <p className="font-semibold text-ink">{CLOSED[bookability.reason].title}</p>
            <p className="mt-1 text-sm text-muted">{CLOSED[bookability.reason].text}</p>
          </div>
        )}
      </div>
    </section>
  );
}
