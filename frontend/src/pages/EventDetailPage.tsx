import { useId } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { getEvent } from '../api/events';
import type { EventDto } from '../api/types';
import { useAuth } from '../auth/useAuth';
import { BookingPanel } from '../components/BookingPanel';
import { EventPoster } from '../components/EventPoster';
import { Icon } from '../components/Icon';
import { PageHeading } from '../components/PageHeading';
import { Alert } from '../components/ui/Alert';
import { Button, ButtonLink } from '../components/ui/Button';
import { useNow } from '../lib/clock';
import { categoryLabel, formatEventDateTime, formatRelativeTime } from '../lib/format';
import { safeRedirectPath } from '../lib/safeRedirect';
import { usePageTitle } from '../lib/usePageTitle';
import { useQuery } from '../lib/useQuery';

/** The events list passes its own URL in the link state, so "All events" returns to the same search. */
function listPathFrom(state: unknown): string | null {
  if (typeof state !== 'object' || state === null || !('from' in state)) return null;
  const { from } = state as { from: unknown };
  return typeof from === 'string' ? from : null;
}

const ADMIN_STATUS_TEXT: Record<EventDto['status'], string> = {
  DRAFT: 'Draft: guests can’t see this event yet.',
  PUBLISHED: 'Published: guests can see this event.',
  COMPLETED: 'Completed: this event has ended.',
};

/** Admins can open drafts here ("View as a guest"); the bar says what guests see and links back. */
function AdminBar({ event }: { event: EventDto }) {
  return (
    <section
      aria-label="Admin view"
      className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-control border border-line-strong/40 bg-sunken px-4 py-2 text-sm text-ink"
    >
      <p>{ADMIN_STATUS_TEXT[event.status]}</p>
      <Link
        to={`/admin/events/${encodeURIComponent(event.id)}`}
        className="inline-flex min-h-11 items-center font-semibold text-accent-ink underline underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        Manage this event
      </Link>
    </section>
  );
}

export function EventDetailPage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const backTo = safeRedirectPath(listPathFrom(location.state));
  const now = useNow();
  const { user } = useAuth();
  const aboutId = useId();
  // Keeps showing the event while it refetches (after a booking): the panel's confirmation must not unmount.
  const { data: event, error, reload } = useQuery(`event:${id}`, (signal) => getEvent(id, signal));

  const notFound = !event && error?.status === 404;
  const heading = event
    ? event.name
    : notFound
      ? 'Event not found'
      : error
        ? 'We couldn’t load this event'
        : 'Loading event…';
  usePageTitle(event ? event.name : notFound ? 'Event not found' : 'Event');

  const paragraphs = event?.description
    ? event.description
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean)
    : [];
  const upcoming = event ? new Date(event.dateTime).getTime() > now.getTime() : false;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {event && user?.role === 'ADMIN' ? <AdminBar event={event} /> : null}
      <Link
        to={backTo}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-control pr-2 text-sm font-medium text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <Icon name="arrowLeft" className="size-4" />
        All events
      </Link>

      <header className="mt-4 max-w-3xl">
        {event ? (
          <p className="text-xs font-semibold tracking-[0.2em] text-accent-ink uppercase">
            {categoryLabel(event.category)}
          </p>
        ) : null}
        <PageHeading className={`mt-2 ${!event && !error ? 'text-muted' : ''}`}>
          {heading}
        </PageHeading>
        {event ? (
          <ul className="mt-4 flex flex-col gap-2 text-muted sm:flex-row sm:flex-wrap sm:gap-x-6">
            <li className="flex items-start gap-2">
              <Icon name="calendar" className="mt-0.5 size-5 shrink-0" />
              <span>{formatEventDateTime(event.dateTime)}</span>
              {upcoming ? (
                <span className="text-sm leading-6">
                  ({formatRelativeTime(event.dateTime, now)})
                </span>
              ) : null}
            </li>
            <li className="flex items-start gap-2">
              <Icon name="mapPin" className="mt-0.5 size-5 shrink-0" />
              <span>{event.venue}</span>
            </li>
          </ul>
        ) : null}
      </header>

      {event ? (
        // Phones: poster, then the booking panel (the main action), then the description.
        // Desktop: poster + description on the left; the sticky booking panel spans both rows.
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_23rem] lg:grid-rows-[auto_1fr] lg:items-start">
          <div className="aspect-[16/9] overflow-hidden rounded-card border border-line bg-sunken shadow-card lg:col-start-1 lg:row-start-1">
            <EventPoster event={event} alt={`Poster for ${event.name}`} eager />
          </div>
          <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-stretch">
            <BookingPanel event={event} onSeatsChanged={reload} />
          </div>
          <section
            aria-labelledby={aboutId}
            className="rounded-card border border-line bg-surface p-6 lg:col-start-1 lg:row-start-2"
          >
            <h2 id={aboutId} className="font-display text-xl font-semibold text-ink">
              About this event
            </h2>
            {paragraphs.length > 0 ? (
              // Plain text on purpose: descriptions are never rendered as HTML.
              paragraphs.map((paragraph, i) => (
                <p key={i} className="mt-3 leading-relaxed whitespace-pre-line text-ink">
                  {paragraph}
                </p>
              ))
            ) : (
              <p className="mt-3 text-muted">The organiser hasn’t added a description yet.</p>
            )}
            <p className="mt-6 text-sm text-muted">
              Event code <span className="font-mono font-semibold text-ink">{event.code}</span>
            </p>
          </section>
        </div>
      ) : notFound ? (
        <div className="mt-6 max-w-xl space-y-6">
          <p className="text-muted">
            This event doesn’t exist, or it isn’t open to the public yet.
          </p>
          <ButtonLink to="/">Browse events</ButtonLink>
        </div>
      ) : error ? (
        <Alert
          tone="error"
          className="mt-6 max-w-xl"
          action={
            <Button variant="secondary" size="sm" onClick={reload}>
              <Icon name="refresh" className="size-4" />
              Try again
            </Button>
          }
        >
          {error.message}
        </Alert>
      ) : (
        <div aria-hidden="true" className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_23rem]">
          <div className="aspect-[16/9] rounded-card bg-sunken motion-safe:animate-pulse" />
          <div className="h-80 rounded-card bg-sunken motion-safe:animate-pulse" />
        </div>
      )}
    </div>
  );
}
