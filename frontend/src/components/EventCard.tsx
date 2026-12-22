import { useId } from 'react';
import { Link } from 'react-router';
import type { EventDto } from '../api/types';
import { categoryLabel, formatEventDateTime, formatMoney } from '../lib/format';
import { EventPoster } from './EventPoster';
import { Icon } from './Icon';
import { SeatsBadge } from './SeatsBadge';

/** One event in the grid. The title link covers the whole card ("stretched link"). */
export function EventCard({ event, linkState }: { event: EventDto; linkState?: unknown }) {
  const titleId = useId();
  return (
    <article
      aria-labelledby={titleId}
      className="group relative flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card transition duration-200 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus hover:-translate-y-0.5 hover:shadow-card-hover motion-reduce:transition-none motion-reduce:hover:translate-y-0"
    >
      <div className="aspect-[16/10] overflow-hidden bg-sunken">
        <EventPoster
          event={event}
          className="transition duration-500 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
        />
      </div>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <p className="text-xs font-semibold tracking-[0.14em] text-accent-ink uppercase">
          {categoryLabel(event.category)}
        </p>
        <h2 id={titleId} className="font-display text-[1.3rem] leading-snug font-semibold text-ink">
          <Link
            to={`/events/${event.id}`}
            state={linkState}
            className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
          >
            {event.name}
          </Link>
        </h2>
        <ul className="space-y-1.5 text-sm text-muted">
          <li className="flex items-start gap-2">
            <Icon name="calendar" className="mt-0.5 size-4 shrink-0" />
            <span>{formatEventDateTime(event.dateTime)}</span>
          </li>
          <li className="flex items-start gap-2">
            <Icon name="mapPin" className="mt-0.5 size-4 shrink-0" />
            <span className="line-clamp-2">{event.venue}</span>
          </li>
        </ul>
        <div className="mt-auto flex items-end justify-between gap-3 border-t border-line pt-4">
          <p className="leading-none">
            <span className="font-display text-[1.6rem] font-semibold text-ink">
              {formatMoney(event.ticketPrice, event.currency)}
            </span>
            {event.ticketPrice > 0 ? (
              <span className="ml-1.5 text-xs text-muted">per ticket</span>
            ) : null}
          </p>
          <SeatsBadge seatsAvailable={event.seatsAvailable} totalSeats={event.totalSeats} />
        </div>
      </div>
    </article>
  );
}

export function EventCardSkeleton() {
  return (
    <div aria-hidden="true" className="overflow-hidden rounded-card border border-line bg-surface">
      <div className="aspect-[16/10] bg-sunken motion-safe:animate-pulse" />
      <div className="space-y-3 p-5">
        <div className="h-3 w-20 rounded bg-sunken motion-safe:animate-pulse" />
        <div className="h-6 w-4/5 rounded bg-sunken motion-safe:animate-pulse" />
        <div className="h-4 w-3/5 rounded bg-sunken motion-safe:animate-pulse" />
        <div className="h-4 w-2/3 rounded bg-sunken motion-safe:animate-pulse" />
        <div className="h-8 w-full rounded bg-sunken motion-safe:animate-pulse" />
      </div>
    </div>
  );
}
