import { useId } from 'react';
import { Link } from 'react-router';
import type { EventDto } from '../../api/types';
import { adminEventPath } from '../../lib/adminEventQuery';
import { needsCompletion, seatsBooked } from '../../lib/eventAdmin';
import { grouped } from '../../lib/eventLimits';
import { categoryLabel, formatEventDateTime, formatMoney } from '../../lib/format';
import { Icon } from '../Icon';
import { ButtonLink } from '../ui/Button';
import { EventStatusBadge } from './EventStatusBadge';

export function AdminEventRow({ event, now }: { event: EventDto; now: Date }) {
  const titleId = useId();
  const booked = seatsBooked(event);
  return (
    <article
      aria-labelledby={titleId}
      className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <EventStatusBadge status={event.status} />
          <span className="font-mono text-xs font-semibold tracking-wider text-muted">
            {event.code}
          </span>
          <span className="text-xs font-semibold tracking-[0.14em] text-accent-ink uppercase">
            {categoryLabel(event.category)}
          </span>
        </div>
        <h2 id={titleId} className="mt-2 font-display text-xl leading-snug font-semibold text-ink">
          <Link
            to={adminEventPath(event.id)}
            className="rounded-sm decoration-accent/50 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {event.name}
          </Link>
        </h2>
        <ul className="mt-2 flex flex-col gap-1 text-sm text-muted md:flex-row md:flex-wrap md:gap-x-5">
          <li className="flex items-start gap-2">
            <Icon name="calendar" className="mt-0.5 size-4 shrink-0" />
            <span>{formatEventDateTime(event.dateTime)}</span>
          </li>
          <li className="flex min-w-0 items-start gap-2">
            <Icon name="mapPin" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">{event.venue}</span>
          </li>
        </ul>
        {needsCompletion(event, now) ? (
          <p className="mt-3 inline-flex items-start gap-1.5 rounded-control bg-warning-soft px-2.5 py-1.5 text-sm font-medium text-warning">
            <Icon name="clock" className="mt-0.5 size-4 shrink-0" />
            <span>Started: ready to mark as completed</span>
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-t border-line pt-3 sm:flex-col sm:items-end sm:border-0 sm:pt-0">
        <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-sm sm:text-right">
          <dt className="text-muted">Price</dt>
          <dd className="font-semibold text-ink">
            {formatMoney(event.ticketPrice, event.currency)}
          </dd>
          <dt className="text-muted">Seats</dt>
          <dd className="font-semibold text-ink">{`${grouped(booked)} of ${grouped(event.totalSeats)} booked`}</dd>
        </dl>
        <ButtonLink to={`${adminEventPath(event.id)}/edit`} variant="secondary" size="sm">
          <Icon name="pencil" className="size-4" />
          Edit<span className="sr-only"> {event.name}</span>
        </ButtonLink>
      </div>
    </article>
  );
}
