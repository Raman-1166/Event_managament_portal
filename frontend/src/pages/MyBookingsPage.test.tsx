import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { MyBookingDto } from '../api/types';
import { expectNoAxeViolations } from '../test/a11y';
import { daysFromNow, errorResponse, makeMyBooking, NOW } from '../test/fixtures';
import { renderApp, signIn } from '../test/render';
import { API, server } from '../test/server';

const HOUR = 3_600_000;
const inHours = (h: number) => new Date(NOW.getTime() + h * HOUR).toISOString();

const upcoming = makeMyBooking(
  { id: 'bk-up', tickets: 2, totalPrice: 299_800 },
  { id: 'e-up', name: 'Raipur Jazz Night', dateTime: '2027-02-13T14:00:00.000Z' },
);
const closing = makeMyBooking(
  { id: 'bk-closed', tickets: 1, totalPrice: 50_000, cancellableUntil: inHours(-12) },
  { id: 'e-closed', name: 'Tomorrow Show', dateTime: inHours(12) },
);
const cancelled = makeMyBooking(
  {
    id: 'bk-cx',
    status: 'CANCELLED',
    cancelledAt: '2027-01-12T05:00:00.000Z',
    cancellableUntil: null,
  },
  { id: 'e-cx', name: 'Cancelled Gig', dateTime: daysFromNow(20) },
);
const past = makeMyBooking(
  { id: 'bk-past', cancellableUntil: daysFromNow(-6) },
  {
    id: 'e-past',
    name: 'Last Month Match',
    dateTime: daysFromNow(-5),
    status: 'COMPLETED',
    category: 'sports',
  },
);

function mockMine(...responses: (MyBookingDto[] | Response)[]) {
  let calls = 0;
  server.use(
    http.get(`${API}/bookings/me`, () => {
      const response = responses[Math.min(calls, responses.length - 1)];
      calls += 1;
      return response instanceof Response ? response : HttpResponse.json(response);
    }),
  );
  return { calls: () => calls };
}

const names = (region: HTMLElement) =>
  within(region)
    .getAllByRole('article')
    .map((article) => within(article).getByRole('heading').textContent);

describe('MyBookingsPage', () => {
  it('splits upcoming bookings from past and cancelled ones', async () => {
    signIn();
    mockMine([past, cancelled, upcoming, closing]);
    renderApp('/bookings');

    const upcomingRegion = await screen.findByRole('region', { name: /upcoming/i });
    const historyRegion = screen.getByRole('region', { name: /past & cancelled/i });
    expect(names(upcomingRegion)).toEqual(['Tomorrow Show', 'Raipur Jazz Night']);
    expect(names(historyRegion)).toEqual(['Cancelled Gig', 'Last Month Match']);

    const card = within(upcomingRegion).getByRole('article', { name: 'Raipur Jazz Night' });
    expect(within(card).getByText('2 tickets · ₹2,998')).toBeInTheDocument();
    expect(within(card).getByText('Confirmed')).toBeInTheDocument();
    expect(within(card).getByText(/free cancellation until fri, 12 feb 2027/i)).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Raipur Jazz Night' })).toHaveAttribute(
      'href',
      '/events/e-up',
    );

    const gone = within(historyRegion).getByRole('article', { name: 'Cancelled Gig' });
    expect(within(gone).getByText('Cancelled')).toBeInTheDocument();
    expect(within(gone).getByText(/cancelled on 12 jan 2027/i)).toBeInTheDocument();
    expect(within(gone).queryByRole('button', { name: 'Cancel booking' })).not.toBeInTheDocument();
  });

  it('cancels after confirmation and moves the booking to history', async () => {
    signIn();
    mockMine([upcoming]);
    let posts = 0;
    server.use(
      http.post(`${API}/bookings/bk-up/cancel`, () => {
        posts += 1;
        const { cancellableUntil: _omit, ...rest } = upcoming;
        return HttpResponse.json({ ...rest, status: 'CANCELLED', cancelledAt: NOW.toISOString() });
      }),
    );
    const { user } = renderApp('/bookings');

    const card = await screen.findByRole('article', { name: 'Raipur Jazz Night' });
    await user.click(within(card).getByRole('button', { name: 'Cancel booking' }));
    expect(within(card).getByText(/cancel 2 tickets for raipur jazz night\?/i)).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Keep booking' })).toHaveFocus();

    await user.click(within(card).getByRole('button', { name: 'Yes, cancel booking' }));

    const message = await screen.findByText('Booking cancelled. 2 seats were released.');
    await waitFor(() => expect(message).toHaveFocus());
    const history = screen.getByRole('region', { name: /past & cancelled/i });
    const moved = within(history).getByRole('article', { name: 'Raipur Jazz Night' });
    expect(within(moved).getByText('Cancelled')).toBeInTheDocument();
    expect(within(moved).queryByRole('button', { name: 'Cancel booking' })).not.toBeInTheDocument();
    expect(posts).toBe(1);
  });

  it('"Keep booking" closes the question without cancelling and returns focus', async () => {
    signIn();
    mockMine([upcoming]);
    const { user } = renderApp('/bookings');

    const card = await screen.findByRole('article', { name: 'Raipur Jazz Night' });
    await user.click(within(card).getByRole('button', { name: 'Cancel booking' }));
    await user.click(within(card).getByRole('button', { name: 'Keep booking' }));

    expect(within(card).queryByText(/cancel 2 tickets/i)).not.toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Cancel booking' })).toHaveFocus();
  });

  it('hides Cancel once the deadline has passed', async () => {
    signIn();
    mockMine([closing]);
    renderApp('/bookings');

    const card = await screen.findByRole('article', { name: 'Tomorrow Show' });
    expect(within(card).queryByRole('button', { name: 'Cancel booking' })).not.toBeInTheDocument();
    expect(within(card).getByText(/cancellation closed/i)).toBeInTheDocument();
  });

  it('shows the server refusal (with a readable deadline) and reloads the list', async () => {
    signIn();
    const tooLate = { ...upcoming, cancellableUntil: inHours(-1) };
    const list = mockMine([upcoming], [tooLate]);
    server.use(
      http.post(`${API}/bookings/bk-up/cancel`, () =>
        errorResponse(
          400,
          'VALIDATION_ERROR',
          'Bookings can only be cancelled until 24 hours before the event starts (deadline 2027-01-15T03:30:00.000Z)',
        ),
      ),
    );
    const { user } = renderApp('/bookings');

    const card = await screen.findByRole('article', { name: 'Raipur Jazz Night' });
    await user.click(within(card).getByRole('button', { name: 'Cancel booking' }));
    await user.click(within(card).getByRole('button', { name: 'Yes, cancel booking' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/only be cancelled until 24 hours before the event starts/i);
    expect(alert).toHaveTextContent(/deadline Fri, 15 Jan 2027, 9:00 am IST/i);
    await waitFor(() => expect(list.calls()).toBe(2));
    expect(await screen.findByText(/cancellation closed/i)).toBeInTheDocument();
  });

  it('has a friendly empty state', async () => {
    signIn();
    mockMine([]);
    renderApp('/bookings');
    expect(await screen.findByRole('heading', { name: 'No bookings yet' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse events' })).toHaveAttribute('href', '/');
  });

  it('shows a load error with a working retry', async () => {
    signIn();
    mockMine(errorResponse(500, 'INTERNAL_ERROR', 'Internal server error'), [upcoming]);
    const { user } = renderApp('/bookings');

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn.t load your bookings/i);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('article', { name: 'Raipur Jazz Night' })).toBeInTheDocument();
  });

  it('highlights the booking from the confirmation link (#booking-<id>)', async () => {
    signIn();
    mockMine([upcoming, closing]);
    renderApp('/bookings#booking-bk-up');

    const card = await screen.findByRole('article', { name: 'Raipur Jazz Night' });
    expect(card).toHaveAttribute('data-highlighted', 'true');
    await waitFor(() => expect(card).toHaveFocus());
    expect(screen.getByRole('article', { name: 'Tomorrow Show' })).not.toHaveAttribute(
      'data-highlighted',
    );
  });

  it('has no axe violations', async () => {
    signIn();
    mockMine([past, cancelled, upcoming, closing]);
    renderApp('/bookings');
    await screen.findByRole('region', { name: /upcoming/i });
    await expectNoAxeViolations();
  });
});
