import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { EventDto, EventStatus } from '../../api/types';
import { expectNoAxeViolations } from '../../test/a11y';
import {
  daysFromNow,
  errorResponse,
  makeAdmin,
  makeEvent,
  pageResponse,
} from '../../test/fixtures';
import { renderApp, signIn } from '../../test/render';
import { API, server } from '../../test/server';

const draft = makeEvent({
  id: 'evt-nye',
  name: 'New Year’s Eve Gala',
  code: 'NYE-27',
  status: 'DRAFT',
  dateTime: daysFromNow(350),
  totalSeats: 300,
  seatsAvailable: 300,
});
// Sat 13 Feb 2027 (future): 80 of 200 booked.
const live = makeEvent({
  id: 'evt-rjn',
  name: 'Raipur Jazz Night',
  code: 'RJN-27',
  status: 'PUBLISHED',
  totalSeats: 200,
  seatsAvailable: 120,
  description: 'Doors open at 7 pm.',
});
const started = makeEvent({
  id: 'evt-bfn',
  name: 'Bastar Folk Night',
  code: 'BFN-27',
  status: 'PUBLISHED',
  dateTime: daysFromNow(-1),
  totalSeats: 100,
  seatsAvailable: 40,
});

function mockEvent(event: EventDto) {
  let gets = 0;
  server.use(
    http.get(`${API}/events/${event.id}`, () => {
      gets += 1;
      return HttpResponse.json(event);
    }),
  );
  return { gets: () => gets };
}

function mockStatus(event: EventDto, respond?: () => Response) {
  const bodies: { status: EventStatus }[] = [];
  server.use(
    http.put(`${API}/events/${event.id}/status`, async ({ request }) => {
      const body = (await request.json()) as { status: EventStatus };
      bodies.push(body);
      return respond ? respond() : HttpResponse.json({ ...event, status: body.status });
    }),
  );
  return bodies;
}

describe('AdminEventPage', () => {
  it('shows the event, its seats and where to edit or preview it', async () => {
    mockEvent(live);
    signIn(makeAdmin());
    renderApp('/admin/events/evt-rjn');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Raipur Jazz Night' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Published')).toBeInTheDocument();
    expect(screen.getByText('RJN-27')).toBeInTheDocument();
    expect(screen.getByText('80 of 200 booked')).toBeInTheDocument();
    expect(screen.getByText('120 seats left')).toBeInTheDocument();
    expect(screen.getByText('₹1,499 per ticket')).toBeInTheDocument();
    expect(screen.getByText('Doors open at 7 pm.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Edit details' })).toHaveAttribute(
      'href',
      '/admin/events/evt-rjn/edit',
    );
    expect(screen.getByRole('link', { name: 'View as a guest' })).toHaveAttribute(
      'href',
      '/events/evt-rjn',
    );
    expect(screen.getByRole('link', { name: 'All events' })).toHaveAttribute('href', '/admin');
    // Rules shown as reasons instead of buttons that would fail.
    expect(screen.queryByRole('button', { name: 'Mark as completed' })).not.toBeInTheDocument();
    expect(
      screen.getByText('You can mark it as completed once the event has started.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move back to draft' })).not.toBeInTheDocument();
    expect(
      screen.getByText('It can’t go back to draft while 80 seats are booked.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete event' })).not.toBeInTheDocument();
  });

  it('publishes a draft and moves focus to the confirmation', async () => {
    mockEvent(draft);
    const bodies = mockStatus(draft);
    signIn(makeAdmin());
    const { user } = renderApp('/admin/events/evt-nye');

    expect(await screen.findByText('Draft')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Publish event' }));

    const notice = await screen.findByText(
      '“New Year’s Eve Gala” is now published and open for booking.',
    );
    expect(notice).toHaveFocus();
    expect(bodies).toEqual([{ status: 'PUBLISHED' }]);
    expect(screen.getByText('Published')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move back to draft' })).toBeInTheDocument();
  });

  it('explains why a draft whose start has passed cannot be published', async () => {
    mockEvent({ ...draft, dateTime: daysFromNow(-2) });
    signIn(makeAdmin());
    renderApp('/admin/events/evt-nye');

    expect(
      await screen.findByText(
        'It can’t be published because its start time has passed. Change the date first.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish event' })).not.toBeInTheDocument();
  });

  it('moves a published event with no bookings back to draft', async () => {
    const unbooked = { ...live, seatsAvailable: 200 };
    mockEvent(unbooked);
    const bodies = mockStatus(unbooked);
    signIn(makeAdmin());
    const { user } = renderApp('/admin/events/evt-rjn');

    await user.click(await screen.findByRole('button', { name: 'Move back to draft' }));
    expect(
      await screen.findByText(
        '“Raipur Jazz Night” was moved back to draft. Guests can no longer see it.',
      ),
    ).toBeInTheDocument();
    expect(bodies).toEqual([{ status: 'DRAFT' }]);
    expect(screen.getByRole('button', { name: 'Publish event' })).toBeInTheDocument();
  });

  it('marks a started event as completed, after a confirmation step', async () => {
    mockEvent(started);
    const bodies = mockStatus(started);
    signIn(makeAdmin());
    const { user } = renderApp('/admin/events/evt-bfn');

    await user.click(await screen.findByRole('button', { name: 'Mark as completed' }));
    const question = screen.getByRole('group', { name: 'Mark “Bastar Folk Night” as completed?' });
    expect(within(question).getByRole('button', { name: 'Not yet' })).toHaveFocus();
    expect(bodies).toHaveLength(0);

    await user.click(within(question).getByRole('button', { name: 'Not yet' }));
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark as completed' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Mark as completed' }));
    await user.click(screen.getByRole('button', { name: 'Yes, mark as completed' }));
    expect(
      await screen.findByText('“Bastar Folk Night” was marked as completed.'),
    ).toBeInTheDocument();
    expect(bodies).toEqual([{ status: 'COMPLETED' }]);
    expect(
      screen.getByText('Completed events are final: their status can’t change.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as completed' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Seats to add')).not.toBeInTheDocument();
  });

  it('adds seats, checking the number first', async () => {
    mockEvent(live);
    const bodies: unknown[] = [];
    server.use(
      http.post(`${API}/events/evt-rjn/add-seats`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ ...live, totalSeats: 250, seatsAvailable: 170 });
      }),
    );
    signIn(makeAdmin());
    const { user } = renderApp('/admin/events/evt-rjn');

    const input = await screen.findByLabelText('Seats to add');
    await user.click(screen.getByRole('button', { name: 'Add seats' }));
    expect(input).toHaveAccessibleDescription(/whole number of seats from 1 to 9,99,800/i);
    expect(input).toHaveFocus();
    expect(bodies).toHaveLength(0);

    await user.type(input, '50');
    await user.click(screen.getByRole('button', { name: 'Add seats' }));
    expect(await screen.findByText('Added 50 seats. Capacity is now 250.')).toBeInTheDocument();
    expect(bodies).toEqual([{ seats: 50 }]);
    expect(screen.getByText('80 of 250 booked')).toBeInTheDocument();
    expect(input).toHaveValue('');
  });

  it('deletes an event after confirmation and returns to the list with a notice', async () => {
    mockEvent(draft);
    server.use(http.get(`${API}/events/search`, () => pageResponse([], { pageSize: 20 })));
    let deletes = 0;
    server.use(
      http.delete(`${API}/events/evt-nye`, () => {
        deletes += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    signIn(makeAdmin());
    const { user, location } = renderApp('/admin/events/evt-nye');

    await user.click(await screen.findByRole('button', { name: 'Delete event' }));
    expect(screen.getByRole('button', { name: 'Keep event' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Yes, delete event' }));

    await waitFor(() => expect(location().pathname).toBe('/admin'));
    expect(deletes).toBe(1);
    expect(await screen.findByText('“New Year’s Eve Gala” was deleted.')).toBeInTheDocument();
  });

  it('shows the server’s reason when an action is refused, and reloads the event', async () => {
    // No seats are held, but a cancelled booking still exists: only the server knows.
    const unbooked = { ...live, seatsAvailable: 200 };
    const { gets } = mockEvent(unbooked);
    server.use(
      http.delete(`${API}/events/evt-rjn`, () =>
        errorResponse(409, 'CONFLICT', 'Cannot delete an event that has existing bookings'),
      ),
    );
    signIn(makeAdmin());
    const { user } = renderApp('/admin/events/evt-rjn');

    await user.click(await screen.findByRole('button', { name: 'Delete event' }));
    await user.click(screen.getByRole('button', { name: 'Yes, delete event' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Cannot delete an event that has existing bookings',
    );
    await waitFor(() => expect(gets()).toBe(2));
  });

  it('says so for an unknown event', async () => {
    server.use(
      http.get(`${API}/events/missing`, () => errorResponse(404, 'NOT_FOUND', 'Event not found')),
    );
    signIn(makeAdmin());
    renderApp('/admin/events/missing');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Event not found' }),
    ).toBeInTheDocument();
  });

  it('has no axe violations (with the confirmation step open)', async () => {
    mockEvent(started);
    signIn(makeAdmin());
    const { user, container } = renderApp('/admin/events/evt-bfn');
    await user.click(await screen.findByRole('button', { name: 'Mark as completed' }));
    await expectNoAxeViolations(container);
  });
});
