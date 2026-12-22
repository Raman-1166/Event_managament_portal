import { useEffect, useId, useRef } from 'react';
import { Link } from 'react-router';
import type { MyBookingDto } from '../api/types';
import { canCancel, isUpcoming } from '../lib/booking';
import {
  bookingRef,
  categoryLabel,
  formatDateTile,
  formatEventDateTime,
  formatMoney,
  formatShortDate,
  pluralize,
} from '../lib/format';
import { Icon } from './Icon';
import { StatusBadge } from './SeatsBadge';
import { Alert } from './ui/Alert';
import { Button } from './ui/Button';
import { Spinner } from './ui/Spinner';

function DateTile({ dateTime, dimmed }: { dateTime: string; dimmed: boolean }) {
  const tile = formatDateTile(dateTime);
  return (
    <div
      aria-hidden="true"
      className={`flex w-16 shrink-0 flex-col items-center self-start rounded-control border py-2 ${
        dimmed
          ? 'border-line bg-sunken text-muted'
          : 'border-accent/30 bg-accent-soft text-accent-ink'
      }`}
    >
      <span className="text-[0.7rem] font-bold tracking-[0.14em]">{tile.month}</span>
      <span className="font-display text-3xl leading-tight font-semibold">{tile.day}</span>
      <span className="text-[0.7rem] font-semibold tracking-[0.1em]">{tile.weekday}</span>
    </div>
  );
}

interface BookingCardProps {
  booking: MyBookingDto;
  now: Date;
  /** Opened from a confirmation link (#booking-<id>): outlined and focusable. */
  highlighted: boolean;
  confirming: boolean;
  pending: boolean;
  error: string | null;
  onAskCancel: () => void;
  onKeep: () => void;
  onConfirm: () => void;
}

export function BookingCard({
  booking,
  now,
  highlighted,
  confirming,
  pending,
  error,
  onAskCancel,
  onKeep,
  onConfirm,
}: BookingCardProps) {
  const titleId = useId();
  const questionId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  // Opening the question focuses the safe choice; closing it returns focus to "Cancel booking".
  useEffect(() => {
    if (confirming) keepRef.current?.focus();
    else if (wasConfirming.current) cancelRef.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  const upcoming = isUpcoming(booking, now);
  const cancellable = canCancel(booking, now);
  const cancelled = booking.status === 'CANCELLED';
  const status = cancelled
    ? ({ label: 'Cancelled', tone: 'muted' } as const)
    : upcoming
      ? ({ label: 'Confirmed', tone: 'success' } as const)
      : ({ label: 'Past event', tone: 'neutral' } as const);

  return (
    <article
      id={`booking-${booking.id}`}
      aria-labelledby={titleId}
      tabIndex={highlighted ? -1 : undefined}
      data-highlighted={highlighted ? 'true' : undefined}
      className={`flex scroll-mt-24 gap-4 rounded-card border bg-surface p-4 shadow-card focus:outline-2 focus:outline-offset-2 focus:outline-focus sm:gap-5 sm:p-5 ${
        highlighted ? 'border-accent ring-4 ring-accent/15' : 'border-line'
      }`}
    >
      <DateTile dateTime={booking.event.dateTime} dimmed={!upcoming} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge label={status.label} tone={status.tone} />
          <span className="text-xs font-semibold tracking-[0.12em] text-muted uppercase">
            {categoryLabel(booking.event.category)}
          </span>
        </div>
        <h3 id={titleId} className="mt-2 font-display text-xl leading-snug font-semibold text-ink">
          <Link
            to={`/events/${booking.event.id}`}
            className="rounded-sm decoration-accent/50 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {booking.event.name}
          </Link>
        </h3>
        <ul className="mt-2 space-y-1 text-sm text-muted">
          <li className="flex items-start gap-2">
            <Icon name="calendar" className="mt-0.5 size-4 shrink-0" />
            <span>{formatEventDateTime(booking.event.dateTime)}</span>
          </li>
          <li className="flex items-start gap-2">
            <Icon name="mapPin" className="mt-0.5 size-4 shrink-0" />
            <span>{booking.event.venue}</span>
          </li>
        </ul>
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
          <p className="font-semibold text-ink">
            {`${pluralize(booking.tickets, 'ticket')} · ${formatMoney(booking.totalPrice, booking.event.currency)}`}
          </p>
          <p className="text-muted">
            Ref{' '}
            <span className="font-mono font-semibold tracking-wider text-ink">
              {bookingRef(booking.id)}
            </span>
          </p>
        </div>

        {cancelled && booking.cancelledAt ? (
          <p className="mt-2 text-sm text-muted">
            Cancelled on {formatShortDate(booking.cancelledAt)}
          </p>
        ) : null}

        {upcoming && cancellable && booking.cancellableUntil ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="flex items-start gap-2 text-sm text-muted">
              <Icon name="clock" className="mt-0.5 size-4 shrink-0" />
              <span>Free cancellation until {formatEventDateTime(booking.cancellableUntil)}</span>
            </p>
            {!confirming ? (
              <Button ref={cancelRef} variant="secondary" size="sm" onClick={onAskCancel}>
                Cancel booking
              </Button>
            ) : null}
          </div>
        ) : null}

        {upcoming && !cancellable ? (
          <p className="mt-4 flex items-start gap-2 border-t border-line pt-4 text-sm text-muted">
            <Icon name="clock" className="mt-0.5 size-4 shrink-0" />
            <span>
              {booking.cancellableUntil
                ? `Cancellation closed on ${formatEventDateTime(booking.cancellableUntil)}.`
                : 'Cancellation closed.'}
            </span>
          </p>
        ) : null}

        {confirming ? (
          <div
            role="group"
            aria-labelledby={questionId}
            className="mt-3 rounded-control border border-danger/30 bg-danger-soft p-4"
          >
            <p id={questionId} className="font-semibold text-ink">
              Cancel {pluralize(booking.tickets, 'ticket')} for {booking.event.name}?
            </p>
            <p className="mt-1 text-sm text-ink">
              Your seats will be released to other guests. This can’t be undone.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                ref={keepRef}
                variant="secondary"
                size="sm"
                onClick={onKeep}
                disabled={pending}
              >
                Keep booking
              </Button>
              <Button variant="danger" size="sm" onClick={onConfirm} disabled={pending}>
                {pending ? (
                  <>
                    <Spinner />
                    Cancelling…
                  </>
                ) : (
                  'Yes, cancel booking'
                )}
              </Button>
            </div>
          </div>
        ) : null}

        {error ? (
          <Alert tone="error" className="mt-3">
            {error}
          </Alert>
        ) : null}
      </div>
    </article>
  );
}
