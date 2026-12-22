import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { cancelBooking, getMyBookings } from '../api/bookings';
import { toApiError } from '../api/errors';
import type { MyBookingDto } from '../api/types';
import { BookingCard } from '../components/BookingCard';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { PageHeading } from '../components/PageHeading';
import { Alert } from '../components/ui/Alert';
import { Button, ButtonLink } from '../components/ui/Button';
import { partitionBookings } from '../lib/booking';
import { useNow } from '../lib/clock';
import { humanizeTimestamps, pluralize } from '../lib/format';
import { usePageTitle } from '../lib/usePageTitle';
import { useQuery } from '../lib/useQuery';

const HASH_PREFIX = '#booking-';

export function MyBookingsPage() {
  usePageTitle('My bookings');
  const now = useNow();
  const { hash } = useLocation();
  const highlightId = hash.startsWith(HASH_PREFIX)
    ? decodeURIComponent(hash.slice(HASH_PREFIX.length))
    : null;
  const upcomingId = useId();
  const historyId = useId();

  const { data, error, reload, setData } = useQuery('bookings:me', (signal) =>
    getMyBookings(signal),
  );

  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<{ id: string; message: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const focusedHighlight = useRef<string | null>(null);

  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  // Coming from a booking confirmation: bring that booking into view once the list has loaded.
  useEffect(() => {
    if (!data || !highlightId || focusedHighlight.current === highlightId) return;
    const card = document.getElementById(`booking-${highlightId}`);
    if (card) {
      focusedHighlight.current = highlightId;
      card.focus();
    }
  }, [data, highlightId]);

  function askCancel(id: string) {
    setConfirmingId(id);
    setCancelError(null);
    setNotice(null);
  }

  async function confirmCancel(booking: MyBookingDto) {
    if (pendingId) return;
    setPendingId(booking.id);
    setCancelError(null);
    try {
      const updated = await cancelBooking(booking.id);
      setData((list) =>
        list.map((b) =>
          b.id === booking.id
            ? {
                ...b,
                status: updated.status,
                cancelledAt: updated.cancelledAt,
                cancellableUntil: null,
              }
            : b,
        ),
      );
      setConfirmingId(null);
      setNotice(
        `Booking cancelled. ${pluralize(booking.tickets, 'seat')} ${booking.tickets === 1 ? 'was' : 'were'} released.`,
      );
    } catch (err) {
      // The server has the final word (deadline passed, already cancelled…): show why and refresh.
      setConfirmingId(null);
      setCancelError({ id: booking.id, message: humanizeTimestamps(toApiError(err).message) });
      reload();
    } finally {
      setPendingId(null);
    }
  }

  const { upcoming, history } = data ? partitionBookings(data, now) : { upcoming: [], history: [] };

  const renderCard = (booking: MyBookingDto) => (
    <li key={booking.id}>
      <BookingCard
        booking={booking}
        now={now}
        highlighted={booking.id === highlightId}
        confirming={confirmingId === booking.id}
        pending={pendingId === booking.id}
        error={cancelError?.id === booking.id ? cancelError.message : null}
        onAskCancel={() => askCancel(booking.id)}
        onKeep={() => setConfirmingId(null)}
        onConfirm={() => void confirmCancel(booking)}
      />
    </li>
  );

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <PageHeading>My bookings</PageHeading>
      <p className="mt-2 text-muted">
        Your tickets in one place. Cancel for free until the deadline shown on each booking.
      </p>

      {notice ? (
        <Alert tone="success" live={false} messageRef={noticeRef} className="mt-6">
          {notice}
        </Alert>
      ) : null}

      <div className="mt-8">
        {!data && error ? (
          <Alert
            tone="error"
            title="We couldn’t load your bookings"
            action={
              <Button variant="secondary" size="sm" onClick={reload}>
                <Icon name="refresh" className="size-4" />
                Try again
              </Button>
            }
          >
            {error.message}
          </Alert>
        ) : !data ? (
          <div aria-hidden="true" className="space-y-4">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-40 rounded-card border border-line bg-surface motion-safe:animate-pulse"
              />
            ))}
          </div>
        ) : data.length === 0 ? (
          <EmptyState
            icon="ticket"
            title="No bookings yet"
            action={<ButtonLink to="/">Browse events</ButtonLink>}
          >
            When you book tickets, they’ll appear here with everything you need for the day.
          </EmptyState>
        ) : (
          <>
            {error ? (
              <Alert
                tone="warning"
                className="mb-6"
                title="We couldn’t refresh your bookings"
                action={
                  <Button variant="secondary" size="sm" onClick={reload}>
                    Try again
                  </Button>
                }
              >
                {error.message}
              </Alert>
            ) : null}

            <section aria-labelledby={upcomingId}>
              <h2 id={upcomingId} className="font-display text-2xl font-semibold text-ink">
                Upcoming <span className="text-lg font-normal text-muted">({upcoming.length})</span>
              </h2>
              {upcoming.length > 0 ? (
                <ul className="mt-4 space-y-4">{upcoming.map(renderCard)}</ul>
              ) : (
                <p className="mt-3 text-muted">
                  No upcoming bookings.{' '}
                  <Link
                    to="/"
                    className="font-semibold text-accent-ink underline underline-offset-4"
                  >
                    Find something to see
                  </Link>
                </p>
              )}
            </section>

            {history.length > 0 ? (
              <section aria-labelledby={historyId} className="mt-12">
                <h2 id={historyId} className="font-display text-2xl font-semibold text-ink">
                  Past &amp; cancelled{' '}
                  <span className="text-lg font-normal text-muted">({history.length})</span>
                </h2>
                <ul className="mt-4 space-y-4">{history.map(renderCard)}</ul>
              </section>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
