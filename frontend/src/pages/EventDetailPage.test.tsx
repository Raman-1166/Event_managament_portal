import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { EventDto } from '../api/types';
import { bookingRef } from '../lib/format';
import { expectNoAxeViolations } from '../test/a11y';
import { daysFromNow, errorResponse, makeAdmin, makeBooking, makeEvent } from '../test/fixtures';
import { renderApp, signIn } from '../test/render';
import { API, server } from '../test/server';

const BACKEND_KEY = /^[A-Za-z0-9_.:-]{1,255}$/;

/** GET /events/e1 answers with each event in turn (the last one repeats). */
function mockEvent(...versions: EventDto[]) {
  let calls = 0;
  server.use(
    http.get(`${API}/events/e1`, () => {
      const event = versions[Math.min(calls, versions.length - 1)];
      calls += 1;
      return HttpResponse.json(event);
    }),
  );
  return { calls: () => calls };
}

type BookResponder = (attempt: number) => Response | Promise<Response>;

function mockBooking(respond: BookResponder) {
  const attempts: { key: string | null; body: unknown }[] = [];
  server.use(
    http.post(`${API}/events/e1/book`, async ({ request }) => {
      attempts.push({ key: request.headers.get('idempotency-key'), body: await request.json() });
      return respond(attempts.length);
    }),
  );
  return attempts;
}

const jazz = makeEvent({
  id: 'e1',
  name: 'Raipur Jazz Night',
  seatsAvailable: 120,
  totalSeats: 200,
  description: 'Doors open at 7 pm.\n<img src=x onerror=alert(1)>',
});
const booking = makeBooking({
  id: '3f2b9c1d-8e7a-4b6c-9d0e-1f2a3b4c5d6e',
  eventId: 'e1',
  tickets: 2,
});

const bookingPanel = () => screen.getByRole('region', { name: 'Book tickets' });

describe('EventDetailPage', () => {
  it('shows the event, with the description as plain text', async () => {
    signIn();
    mockEvent(jazz);
    renderApp('/events/e1');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Raipur Jazz Night' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Sat, 13 Feb 2027/)).toBeInTheDocument();
    expect(screen.getByText('Pandit Deendayal Upadhyay Auditorium, Raipur')).toBeInTheDocument();
    expect(within(bookingPanel()).getByText('120 of 200 seats left')).toBeInTheDocument();
    expect(
      within(bookingPanel()).getByText('₹1,499', { selector: 'p > span' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/<img src=x onerror=alert\(1\)>/)).toBeInTheDocument();
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(document.title).toBe('Raipur Jazz Night · Marquee');
  });

  it('puts the booking panel before the description, so the main action comes first on phones', async () => {
    signIn();
    mockEvent(jazz);
    renderApp('/events/e1');

    const about = await screen.findByRole('region', { name: 'About this event' });
    // Single-column layouts follow document order; the desktop grid moves the panel to the right.
    expect(bookingPanel().compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('shows a not-found page for unknown (or draft) events', async () => {
    signIn();
    server.use(
      http.get(`${API}/events/e1`, () => errorResponse(404, 'NOT_FOUND', 'Event not found')),
    );
    renderApp('/events/e1');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Event not found' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse events' })).toHaveAttribute('href', '/');
  });

  it('gives admins a way back to managing the event, and says when guests cannot see it', async () => {
    signIn(makeAdmin());
    mockEvent({ ...jazz, status: 'DRAFT' });
    renderApp(`/events/${jazz.id}`);

    const bar = await screen.findByRole('region', { name: 'Admin view' });
    expect(bar).toHaveTextContent('Draft: guests can’t see this event yet.');
    expect(within(bar).getByRole('link', { name: 'Manage this event' })).toHaveAttribute(
      'href',
      `/admin/events/${jazz.id}`,
    );
  });

  it('shows no admin bar to guests', async () => {
    signIn();
    mockEvent(jazz);
    renderApp(`/events/${jazz.id}`);
    await screen.findByRole('heading', { level: 1, name: jazz.name });
    expect(screen.queryByRole('region', { name: 'Admin view' })).not.toBeInTheDocument();
  });

  it('explains why a sold-out, started or ended event cannot be booked', async () => {
    signIn();
    const cases: [Partial<EventDto>, RegExp][] = [
      [{ seatsAvailable: 0 }, /all seats for this event have been booked/i],
      [{ dateTime: daysFromNow(-1) }, /this event has already started/i],
      [{ dateTime: daysFromNow(-1), status: 'COMPLETED' }, /this event has ended/i],
    ];
    for (const [overrides, message] of cases) {
      mockEvent({ ...jazz, ...overrides });
      const { unmount } = renderApp('/events/e1');
      expect(
        await within(await screen.findByRole('region', { name: 'Book tickets' })).findByText(
          message,
        ),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^book/i })).not.toBeInTheDocument();
      unmount();
    }
  });

  it('limits tickets to 10 per booking and to the seats left, and shows the total', async () => {
    signIn();
    mockEvent({ ...jazz, seatsAvailable: 3, ticketPrice: 50_000 });
    const { user } = renderApp('/events/e1');

    const tickets = await screen.findByRole('spinbutton', { name: 'Tickets' });
    const add = screen.getByRole('button', { name: 'Add one ticket' });
    const remove = screen.getByRole('button', { name: 'Remove one ticket' });
    expect(tickets).toHaveValue(1);
    expect(remove).toBeDisabled();

    await user.click(add);
    await user.click(add);
    expect(tickets).toHaveValue(3);
    expect(add).toBeDisabled();
    expect(within(bookingPanel()).getByText('₹1,500')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Book 3 tickets' })).toBeEnabled();

    await user.clear(tickets);
    await user.type(tickets, '25');
    await user.tab();
    expect(tickets).toHaveValue(3);
  });

  it('caps a big venue at 10 tickets', async () => {
    signIn();
    mockEvent(jazz);
    const { user } = renderApp('/events/e1');
    const tickets = await screen.findByRole('spinbutton', { name: 'Tickets' });
    expect(tickets).toHaveAttribute('max', '10');
    expect(tickets).toHaveAccessibleDescription(/up to 10 per booking/i);
    await user.clear(tickets);
    await user.type(tickets, '11');
    await user.tab();
    expect(tickets).toHaveValue(10);
  });

  it('books with an Idempotency-Key, confirms, and refreshes the seats', async () => {
    signIn();
    mockEvent(jazz, { ...jazz, seatsAvailable: 118 });
    const attempts = mockBooking(() => HttpResponse.json(booking, { status: 201 }));
    const { user } = renderApp('/events/e1');

    await user.click(await screen.findByRole('button', { name: 'Add one ticket' }));
    await user.click(screen.getByRole('button', { name: 'Book 2 tickets' }));

    const heading = await screen.findByRole('heading', { name: /you.re going/i });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.body).toEqual({ tickets: 2 });
    expect(attempts[0]?.key).toMatch(BACKEND_KEY);
    expect(screen.getByText(/2 tickets confirmed/i)).toBeInTheDocument();
    expect(screen.getByText(bookingRef(booking.id))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View my bookings' })).toHaveAttribute(
      'href',
      `/bookings#booking-${booking.id}`,
    );
    expect(screen.queryByText(/already received this booking/i)).not.toBeInTheDocument();
    expect(await within(bookingPanel()).findByText('118 of 200 seats left')).toBeInTheDocument();
  });

  it('retries a failed attempt with the SAME key, so a lost response cannot double-book', async () => {
    signIn();
    mockEvent(jazz);
    const attempts = mockBooking((attempt) =>
      attempt === 1
        ? HttpResponse.error()
        : HttpResponse.json(booking, { status: 201, headers: { 'Idempotent-Replayed': 'true' } }),
    );
    const { user } = renderApp('/events/e1');

    await user.click(await screen.findByRole('button', { name: 'Book 1 ticket' }));
    const alert = await within(bookingPanel()).findByRole('alert');
    expect(alert).toHaveTextContent(/couldn.t reach the server/i);
    expect(alert).toHaveTextContent(/safe to try again/i);

    await user.click(screen.getByRole('button', { name: 'Book 1 ticket' }));

    expect(await screen.findByRole('heading', { name: /you.re going/i })).toBeInTheDocument();
    expect(attempts).toHaveLength(2);
    expect(attempts[1]?.key).toBe(attempts[0]?.key);
    expect(screen.getByText(/already received this booking/i)).toBeInTheDocument();
  });

  it('uses a NEW key when the ticket count changes after a failed attempt', async () => {
    signIn();
    mockEvent(jazz);
    const attempts = mockBooking((attempt) =>
      attempt === 1 ? HttpResponse.error() : HttpResponse.json(booking, { status: 201 }),
    );
    const { user } = renderApp('/events/e1');

    await user.click(await screen.findByRole('button', { name: 'Book 1 ticket' }));
    await within(bookingPanel()).findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Add one ticket' }));
    await user.click(screen.getByRole('button', { name: 'Book 2 tickets' }));

    await screen.findByRole('heading', { name: /you.re going/i });
    expect(attempts.map((a) => a.body)).toEqual([{ tickets: 1 }, { tickets: 2 }]);
    expect(attempts[1]?.key).not.toBe(attempts[0]?.key);
  });

  it('shows a definitive refusal as the server says it, refreshes the event, and never reuses that key', async () => {
    signIn();
    mockEvent(jazz, { ...jazz, seatsAvailable: 4 });
    const attempts = mockBooking((attempt) =>
      attempt === 1
        ? errorResponse(400, 'VALIDATION_ERROR', 'Not enough seats available')
        : HttpResponse.json(booking, { status: 201 }),
    );
    const { user } = renderApp('/events/e1');

    await user.click(await screen.findByRole('button', { name: 'Book 1 ticket' }));
    expect(await within(bookingPanel()).findByRole('alert')).toHaveTextContent(
      'Not enough seats available',
    );
    expect(await within(bookingPanel()).findByText('4 of 200 seats left')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Book 1 ticket' }));
    await screen.findByRole('heading', { name: /you.re going/i });
    expect(attempts[1]?.key).not.toBe(attempts[0]?.key);
  });

  it('sends one request for a double click', async () => {
    signIn();
    mockEvent(jazz);
    const attempts = mockBooking(async () => {
      await delay(50);
      return HttpResponse.json(booking, { status: 201 });
    });
    const { user } = renderApp('/events/e1');

    await user.dblClick(await screen.findByRole('button', { name: 'Book 1 ticket' }));

    await screen.findByRole('heading', { name: /you.re going/i });
    expect(attempts).toHaveLength(1);
  });

  it('lets the user book again after a confirmation', async () => {
    signIn();
    mockEvent(jazz);
    const attempts = mockBooking(() => HttpResponse.json(booking, { status: 201 }));
    const { user } = renderApp('/events/e1');

    await user.click(await screen.findByRole('button', { name: 'Book 1 ticket' }));
    await user.click(await screen.findByRole('button', { name: 'Book more tickets' }));
    await user.click(screen.getByRole('button', { name: 'Book 1 ticket' }));

    await screen.findByRole('heading', { name: /you.re going/i });
    expect(attempts).toHaveLength(2);
    expect(attempts[1]?.key).not.toBe(attempts[0]?.key);
  });

  it('falls back to a drawn poster when the image fails to load', async () => {
    signIn();
    mockEvent({ ...jazz, imageUrl: 'https://img.example/poster.jpg' });
    renderApp('/events/e1');

    const img = await screen.findByRole('img', { name: 'Poster for Raipur Jazz Night' });
    expect(img).toHaveAttribute('src', 'https://img.example/poster.jpg');
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(screen.queryByTestId('poster-fallback')).not.toBeInTheDocument();

    fireEvent.error(img);
    expect(
      screen.queryByRole('img', { name: 'Poster for Raipur Jazz Night' }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('poster-fallback')).toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    signIn();
    mockEvent(jazz);
    renderApp('/events/e1');
    await screen.findByRole('heading', { level: 1, name: 'Raipur Jazz Night' });
    await expectNoAxeViolations();
  });
});
