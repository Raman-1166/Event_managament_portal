import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { addSeats, deleteEvent, setEventStatus } from '../../api/adminEvents';
import { toApiError } from '../../api/errors';
import { getEvent } from '../../api/events';
import type { EventDto, EventStatus } from '../../api/types';
import { EventStatusBadge } from '../../components/admin/EventStatusBadge';
import { EventPoster } from '../../components/EventPoster';
import { Icon } from '../../components/Icon';
import { InlineConfirm } from '../../components/InlineConfirm';
import { PageHeading } from '../../components/PageHeading';
import { Alert } from '../../components/ui/Alert';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { TextField } from '../../components/ui/TextField';
import { adminEventPath } from '../../lib/adminEventQuery';
import { useNow } from '../../lib/clock';
import { adminActions, seatsBooked, type Gate } from '../../lib/eventAdmin';
import { grouped } from '../../lib/eventLimits';
import { categoryLabel, formatEventDateTime, formatMoney, pluralize } from '../../lib/format';
import { noticeState, useFlashNotice } from '../../lib/useFlashNotice';
import { usePageTitle } from '../../lib/usePageTitle';
import { useQuery } from '../../lib/useQuery';

type Action = 'publish' | 'unpublish' | 'complete' | 'seats' | 'delete';

const STATUS_NOTICE: Record<EventStatus, (name: string) => string> = {
  PUBLISHED: (name) => `“${name}” is now published and open for booking.`,
  DRAFT: (name) => `“${name}” was moved back to draft. Guests can no longer see it.`,
  COMPLETED: (name) => `“${name}” was marked as completed.`,
};

function statusSummary(event: EventDto, now: Date): string {
  if (event.status === 'COMPLETED') return 'Completed events are final: their status can’t change.';
  if (event.status === 'DRAFT') return 'Draft: guests can’t see it yet.';
  return new Date(event.dateTime).getTime() > now.getTime()
    ? 'Published: guests can see it and book seats until it starts.'
    : 'Published: it has started, so booking is closed.';
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rounded-card border border-line bg-surface p-5">
      <h2 id={id} className="font-display text-lg font-semibold text-ink">
        {title}
      </h2>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

/** A rule the event doesn't meet yet: shown as a reason instead of a button that would fail. */
function Reason({ gate }: { gate: Gate | null }) {
  if (!gate || gate.allowed) return null;
  return (
    <p className="flex items-start gap-2 text-sm text-muted">
      <Icon name="info" className="mt-0.5 size-4 shrink-0" />
      <span>{gate.reason}</span>
    </p>
  );
}

export function AdminEventPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const now = useNow();
  const {
    data: event,
    error,
    reload,
    setData,
  } = useQuery(`admin-event:${id}`, (signal) => getEvent(id, signal));
  const [flash, clearFlash] = useFlashNotice();
  const [notice, setNotice] = useState<string | null>(null);
  const [focusNotice, setFocusNotice] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const [confirming, setConfirming] = useState<'complete' | 'delete' | null>(null);
  const [seatsText, setSeatsText] = useState('');
  const [seatsError, setSeatsError] = useState<string | undefined>(undefined);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const completeRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const seatsRef = useRef<HTMLInputElement>(null);
  const wasConfirming = useRef<'complete' | 'delete' | null>(null);

  const notFound = !event && error?.status === 404;
  usePageTitle(event ? event.name : notFound ? 'Event not found' : 'Event');

  // The button that was pressed is gone after a status change: focus goes to the confirmation.
  useEffect(() => {
    if (focusNotice > 0) noticeRef.current?.focus();
  }, [focusNotice]);

  // "Not yet" / "Keep event" returns focus to the button that opened the question.
  useEffect(() => {
    const closed = wasConfirming.current;
    wasConfirming.current = confirming;
    if (confirming || !closed) return;
    (closed === 'complete' ? completeRef : deleteRef).current?.focus();
  }, [confirming]);

  function announce(message: string) {
    clearFlash();
    setNotice(message);
    setFocusNotice((n) => n + 1);
  }

  /** Runs one admin action; on failure shows the server's reason and refetches the event. */
  async function run(action: Action, work: () => Promise<void>) {
    if (pending) return;
    setPending(action);
    setActionError(null);
    try {
      await work();
    } catch (failure) {
      clearFlash();
      setNotice(null);
      setActionError(toApiError(failure).message);
      // The server knows best (e.g. seats booked meanwhile, or a cancelled booking blocking a delete).
      reload();
    } finally {
      setPending(null);
      setConfirming(null);
    }
  }

  const changeStatus = (current: EventDto, next: EventStatus, action: Action) =>
    run(action, async () => {
      const updated = await setEventStatus(current.id, next);
      setData(() => updated);
      announce(STATUS_NOTICE[next](updated.name));
    });

  function handleAddSeats(current: EventDto, max: number) {
    return (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const text = seatsText.trim();
      const seats = /^\d{1,7}$/.test(text) ? Number(text) : Number.NaN;
      if (!(seats >= 1 && seats <= max)) {
        setSeatsError(`Enter a whole number of seats from 1 to ${grouped(max)}.`);
        seatsRef.current?.focus();
        return;
      }
      setSeatsError(undefined);
      void run('seats', async () => {
        const updated = await addSeats(current.id, seats);
        setData(() => updated);
        setSeatsText('');
        announce(
          `Added ${pluralize(seats, 'seat')}. Capacity is now ${grouped(updated.totalSeats)}.`,
        );
      });
    };
  }

  const remove = (current: EventDto) =>
    run('delete', async () => {
      await deleteEvent(current.id);
      navigate('/admin', { state: noticeState(`“${current.name}” was deleted.`) });
    });

  const heading = event
    ? event.name
    : notFound
      ? 'Event not found'
      : error
        ? 'We couldn’t load this event'
        : 'Loading event…';

  const shownNotice = notice ?? flash;
  const actions = event ? adminActions(event, now) : null;
  const booked = event ? seatsBooked(event) : 0;
  const paragraphs = event?.description
    ? event.description
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean)
    : [];

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Link
        to="/admin"
        className="inline-flex min-h-11 items-center gap-1.5 rounded-control pr-2 text-sm font-medium text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <Icon name="arrowLeft" className="size-4" />
        All events
      </Link>

      <header className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          {event ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <EventStatusBadge status={event.status} />
              <span className="font-mono text-sm font-semibold tracking-wider text-muted">
                {event.code}
              </span>
              <span className="text-xs font-semibold tracking-[0.2em] text-accent-ink uppercase">
                {categoryLabel(event.category)}
              </span>
            </div>
          ) : null}
          <PageHeading className={`mt-3 ${!event && !error ? 'text-muted' : ''}`}>
            {heading}
          </PageHeading>
          {event ? (
            <ul className="mt-4 flex flex-col gap-2 text-muted sm:flex-row sm:flex-wrap sm:gap-x-6">
              <li className="flex items-start gap-2">
                <Icon name="calendar" className="mt-0.5 size-5 shrink-0" />
                <span>{formatEventDateTime(event.dateTime)}</span>
              </li>
              <li className="flex items-start gap-2">
                <Icon name="mapPin" className="mt-0.5 size-5 shrink-0" />
                <span>{event.venue}</span>
              </li>
            </ul>
          ) : null}
        </div>
        {event ? (
          <div className="flex flex-wrap items-center gap-2">
            <ButtonLink to={`${adminEventPath(event.id)}/edit`} variant="secondary">
              <Icon name="pencil" className="size-4" />
              Edit details
            </ButtonLink>
            <ButtonLink to={`/events/${encodeURIComponent(event.id)}`} variant="ghost">
              <Icon name="eye" className="size-4" />
              View as a guest
            </ButtonLink>
          </div>
        ) : null}
      </header>

      {shownNotice ? (
        <Alert
          tone="success"
          className="mt-6"
          live={notice === null}
          messageRef={notice === null ? undefined : noticeRef}
        >
          {shownNotice}
        </Alert>
      ) : null}
      {actionError ? (
        <Alert tone="error" className="mt-6">
          {actionError}
        </Alert>
      ) : null}

      {event && actions ? (
        // Phones: the actions first. Desktop: poster + description left, actions right.
        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
          <div className="space-y-6 lg:col-start-2 lg:row-start-1">
            <Panel title="Status">
              <p className="text-sm text-ink">{statusSummary(event, now)}</p>
              {actions.publish?.allowed ? (
                <Button
                  onClick={() => void changeStatus(event, 'PUBLISHED', 'publish')}
                  disabled={pending !== null}
                  className="w-full"
                >
                  {pending === 'publish' ? <Spinner /> : null}
                  Publish event
                </Button>
              ) : null}
              <Reason gate={actions.publish} />
              {actions.unpublish?.allowed ? (
                <Button
                  variant="secondary"
                  onClick={() => void changeStatus(event, 'DRAFT', 'unpublish')}
                  disabled={pending !== null}
                  className="w-full"
                >
                  {pending === 'unpublish' ? <Spinner /> : null}
                  Move back to draft
                </Button>
              ) : null}
              <Reason gate={actions.unpublish} />
              {actions.complete?.allowed && confirming !== 'complete' ? (
                <Button
                  ref={completeRef}
                  onClick={() => setConfirming('complete')}
                  disabled={pending !== null}
                  className="w-full"
                >
                  Mark as completed
                </Button>
              ) : null}
              {actions.complete?.allowed && confirming === 'complete' ? (
                <InlineConfirm
                  question={`Mark “${event.name}” as completed?`}
                  keepLabel="Not yet"
                  confirmLabel="Yes, mark as completed"
                  pendingLabel="Saving…"
                  tone="primary"
                  pending={pending === 'complete'}
                  onKeep={() => setConfirming(null)}
                  onConfirm={() => void changeStatus(event, 'COMPLETED', 'complete')}
                >
                  This is final: its status can’t change again.
                </InlineConfirm>
              ) : null}
              <Reason gate={actions.complete} />
            </Panel>

            <Panel title="Seats">
              <div>
                <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-sunken">
                  <div
                    className="h-full rounded-full bg-ink"
                    style={{
                      width: `${event.totalSeats > 0 ? Math.round((booked / event.totalSeats) * 100) : 0}%`,
                    }}
                  />
                </div>
                <div className="mt-2 flex flex-wrap justify-between gap-x-4 text-sm">
                  <p className="font-semibold text-ink">{`${grouped(booked)} of ${grouped(event.totalSeats)} booked`}</p>
                  <p className="text-muted">
                    {event.seatsAvailable === 0
                      ? 'Sold out'
                      : `${pluralize(event.seatsAvailable, 'seat')} left`}
                  </p>
                </div>
                <p className="mt-1 text-sm text-muted">
                  {event.ticketPrice === 0
                    ? 'Free entry'
                    : `${formatMoney(event.ticketPrice, event.currency)} per ticket`}
                </p>
              </div>
              {actions.addSeats?.allowed ? (
                <form
                  noValidate
                  onSubmit={handleAddSeats(event, actions.addSeats.max)}
                  className="flex items-start gap-2 border-t border-line pt-3"
                >
                  <TextField
                    ref={seatsRef}
                    label="Seats to add"
                    hint={`Up to ${grouped(actions.addSeats.max)} more.`}
                    inputMode="numeric"
                    autoComplete="off"
                    value={seatsText}
                    onChange={(e) => {
                      setSeatsText(e.target.value);
                      setSeatsError(undefined);
                    }}
                    error={seatsError}
                    className="min-w-0 flex-1"
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    disabled={pending !== null}
                    className="mt-[1.625rem] shrink-0"
                  >
                    {pending === 'seats' ? <Spinner /> : <Icon name="plus" className="size-4" />}
                    Add seats
                  </Button>
                </form>
              ) : null}
              <Reason gate={actions.addSeats} />
            </Panel>

            {actions.remove ? (
              <Panel title="Remove">
                {actions.remove.allowed && confirming !== 'delete' ? (
                  <Button
                    ref={deleteRef}
                    variant="secondary"
                    onClick={() => setConfirming('delete')}
                    disabled={pending !== null}
                    className="w-full"
                  >
                    <Icon name="trash" className="size-4" />
                    Delete event
                  </Button>
                ) : null}
                {actions.remove.allowed && confirming === 'delete' ? (
                  <InlineConfirm
                    question={`Delete “${event.name}”?`}
                    keepLabel="Keep event"
                    confirmLabel="Yes, delete event"
                    pendingLabel="Deleting…"
                    pending={pending === 'delete'}
                    onKeep={() => setConfirming(null)}
                    onConfirm={() => void remove(event)}
                  >
                    It is removed for good. This can’t be undone.
                  </InlineConfirm>
                ) : null}
                <Reason gate={actions.remove} />
              </Panel>
            ) : null}
          </div>

          <div className="space-y-6 lg:col-start-1 lg:row-start-1">
            <div className="aspect-[16/9] overflow-hidden rounded-card border border-line bg-sunken">
              <EventPoster event={event} alt={`Poster for ${event.name}`} eager />
            </div>
            <Panel title="Description">
              {paragraphs.length > 0 ? (
                // Plain text on purpose: descriptions are never rendered as HTML.
                paragraphs.map((paragraph, i) => (
                  <p key={i} className="leading-relaxed whitespace-pre-line text-ink">
                    {paragraph}
                  </p>
                ))
              ) : (
                <p className="text-muted">No description yet. Add one with Edit details.</p>
              )}
            </Panel>
          </div>
        </div>
      ) : notFound ? (
        <div className="mt-6 max-w-xl space-y-6">
          <p className="text-muted">It may have been deleted.</p>
          <ButtonLink to="/admin">Back to all events</ButtonLink>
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
        <div aria-hidden="true" className="mt-8 h-80 animate-pulse rounded-card bg-sunken" />
      )}
    </div>
  );
}
