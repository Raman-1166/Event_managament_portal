import { Link, useParams } from 'react-router';
import { getEvent } from '../../api/events';
import { EventForm } from '../../components/admin/EventForm';
import { Icon } from '../../components/Icon';
import { PageHeading } from '../../components/PageHeading';
import { Alert } from '../../components/ui/Alert';
import { Button, ButtonLink } from '../../components/ui/Button';
import { adminEventPath } from '../../lib/adminEventQuery';
import { usePageTitle } from '../../lib/usePageTitle';
import { useQuery } from '../../lib/useQuery';

const backLinkClass =
  'inline-flex min-h-11 items-center gap-1.5 rounded-control pr-2 text-sm font-medium text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

function BackLink({ to, children }: { to: string; children: string }) {
  return (
    <Link to={to} className={backLinkClass}>
      <Icon name="arrowLeft" className="size-4" />
      {children}
    </Link>
  );
}

export function AdminEventCreatePage() {
  usePageTitle('New event');
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <BackLink to="/admin">All events</BackLink>
      <PageHeading className="mt-4">New event</PageHeading>
      <p className="mt-3 text-muted">
        New events start as drafts, so you can check them before guests see them.
      </p>
      <EventForm />
    </div>
  );
}

export function AdminEventEditPage() {
  const { id = '' } = useParams();
  const {
    data: event,
    error,
    reload,
  } = useQuery(`admin-event:${id}`, (signal) => getEvent(id, signal));
  const notFound = !event && error?.status === 404;
  usePageTitle(event ? `Edit ${event.name}` : notFound ? 'Event not found' : 'Edit event');

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      {event ? (
        <BackLink to={adminEventPath(event.id)}>Back to event</BackLink>
      ) : (
        <BackLink to="/admin">All events</BackLink>
      )}
      <PageHeading className={`mt-4 ${!event && !error ? 'text-muted' : ''}`}>
        {event
          ? 'Edit event'
          : notFound
            ? 'Event not found'
            : error
              ? 'We couldn’t load this event'
              : 'Loading event…'}
      </PageHeading>

      {event ? (
        <>
          <p className="mt-3 text-muted">
            {event.name} · <span className="font-mono font-semibold text-ink">{event.code}</span>
          </p>
          {/* Keyed so a different event starts from its own saved values. */}
          <EventForm key={event.id} original={event} />
        </>
      ) : notFound ? (
        <div className="mt-6 space-y-6">
          <p className="text-muted">It may have been deleted.</p>
          <ButtonLink to="/admin">Back to all events</ButtonLink>
        </div>
      ) : error ? (
        <Alert
          tone="error"
          className="mt-6"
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
        <div aria-hidden="true" className="mt-8 h-96 animate-pulse rounded-card bg-sunken" />
      )}
    </div>
  );
}
