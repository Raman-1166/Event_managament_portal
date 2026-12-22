import { screen, waitFor } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { EventDto } from '../../api/types';
import { expectNoAxeViolations } from '../../test/a11y';
import { errorResponse, makeAdmin, makeEvent } from '../../test/fixtures';
import { renderApp, signIn } from '../../test/render';
import { API, server } from '../../test/server';

function mockEvent(event: EventDto) {
  server.use(http.get(`${API}/events/${event.id}`, () => HttpResponse.json(event)));
}

function mockCreate(respond: (body: Record<string, unknown>) => Response) {
  const bodies: unknown[] = [];
  server.use(
    http.post(`${API}/events`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      bodies.push(body);
      return respond(body);
    }),
  );
  return bodies;
}

function mockUpdate(id: string, respond: (body: Record<string, unknown>) => Response) {
  const bodies: unknown[] = [];
  server.use(
    http.put(`${API}/events/${id}`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      bodies.push(body);
      return respond(body);
    }),
  );
  return bodies;
}

const created = makeEvent({
  id: 'evt-new',
  name: 'Bastar Folk Night',
  code: 'BFN-27',
  status: 'DRAFT',
  dateTime: '2027-03-20T13:00:00.000Z',
});

async function fillValidForm(user: UserEvent) {
  await user.type(await screen.findByLabelText('Event name'), 'Bastar Folk Night');
  await user.type(screen.getByLabelText('Event code'), 'BFN-27');
  await user.selectOptions(screen.getByLabelText('Category'), 'concert');
  await user.type(screen.getByLabelText('Venue'), 'Rangmandir, Jagdalpur');
  await user.type(screen.getByLabelText('Date'), '2027-03-20');
  await user.type(screen.getByLabelText('Start time (IST)'), '18:30');
  await user.type(screen.getByLabelText('Ticket price (₹)'), '499.50');
  await user.type(screen.getByLabelText('Capacity (seats)'), '250');
  await user.type(screen.getByLabelText('Description'), 'Dhol, mandar and the Gaur dance.');
}

describe('AdminEventCreatePage', () => {
  it('checks every field before calling the API and focuses the first problem', async () => {
    const bodies = mockCreate(() => HttpResponse.json(created, { status: 201 }));
    signIn(makeAdmin());
    const { user } = renderApp('/admin/events/new');

    expect(await screen.findByRole('heading', { level: 1, name: 'New event' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    const name = screen.getByLabelText('Event name');
    expect(name).toHaveFocus();
    expect(name).toHaveAccessibleDescription(/enter the event name/i);
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Category')).toHaveAccessibleDescription(/choose a category/i);
    expect(screen.getByLabelText('Start time (IST)')).toHaveAccessibleDescription(
      /enter the start time/i,
    );
    expect(screen.getByLabelText('Capacity (seats)')).toHaveAccessibleDescription(
      /enter the number of seats/i,
    );
    expect(bodies).toHaveLength(0);
  });

  it('creates a draft by default, sending paise and the IST start as a UTC instant', async () => {
    const bodies = mockCreate(() => HttpResponse.json(created, { status: 201 }));
    mockEvent(created);
    signIn(makeAdmin());
    const { user, location } = renderApp('/admin/events/new');

    await fillValidForm(user);
    expect(screen.getByRole('radio', { name: 'Draft' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Draft' })).toHaveAccessibleDescription(
      /hidden from guests/i,
    );
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(location().pathname).toBe('/admin/events/evt-new'));
    expect(bodies).toEqual([
      {
        code: 'BFN-27',
        name: 'Bastar Folk Night',
        venue: 'Rangmandir, Jagdalpur',
        category: 'concert',
        dateTime: '2027-03-20T13:00:00.000Z',
        ticketPrice: 49_950,
        seatsAvailable: 250,
        description: 'Dhol, mandar and the Gaur dance.',
        imageUrl: null,
        status: 'DRAFT',
      },
    ]);
    expect(
      await screen.findByText(
        '“Bastar Folk Night” was created as a draft. Publish it when you’re ready.',
      ),
    ).toBeInTheDocument();
    // Shown once: removed from the history entry, so a reload or Back doesn't repeat it.
    await waitFor(() => expect(location().state).toBeNull());
    expect(
      screen.getByText('“Bastar Folk Night” was created as a draft. Publish it when you’re ready.'),
    ).toBeInTheDocument();
  });

  it('can publish straight away', async () => {
    const live = { ...created, status: 'PUBLISHED' as const };
    const bodies = mockCreate(() => HttpResponse.json(live, { status: 201 }));
    mockEvent(live);
    signIn(makeAdmin());
    const { user } = renderApp('/admin/events/new');

    await fillValidForm(user);
    await user.click(screen.getByRole('radio', { name: 'Published' }));
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    expect(
      await screen.findByText('“Bastar Folk Night” is published and open for booking.'),
    ).toBeInTheDocument();
    expect(bodies[0]).toMatchObject({ status: 'PUBLISHED' });
  });

  it('shows a taken event code on the code field', async () => {
    mockCreate(() => errorResponse(409, 'CONFLICT', 'Event code already exists'));
    signIn(makeAdmin());
    const { user } = renderApp('/admin/events/new');

    await fillValidForm(user);
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    const code = screen.getByLabelText('Event code');
    await waitFor(() => expect(code).toHaveAccessibleDescription(/event code already exists/i));
    expect(code).toHaveFocus();
  });

  it('puts server validation details on the matching fields', async () => {
    mockCreate(() =>
      errorResponse(400, 'VALIDATION_ERROR', 'imageUrl must be at most 2048 characters', [
        { path: 'imageUrl', message: 'imageUrl must be at most 2048 characters' },
      ]),
    );
    signIn(makeAdmin());
    const { user } = renderApp('/admin/events/new');

    await fillValidForm(user);
    await user.type(screen.getByLabelText('Image URL'), 'https://cdn.example.com/bfn.jpg');
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    const image = screen.getByLabelText('Image URL');
    await waitFor(() => expect(image).toHaveAccessibleDescription(/at most 2048 characters/));
    expect(image).toHaveFocus();
  });

  it('shows other failures above the form, and sends one request for a double click', async () => {
    const bodies = mockCreate(() =>
      errorResponse(400, 'VALIDATION_ERROR', 'Event date must be in the future'),
    );
    signIn(makeAdmin());
    const { user } = renderApp('/admin/events/new');

    await fillValidForm(user);
    await user.dblClick(screen.getByRole('button', { name: 'Create event' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Event date must be in the future');
    expect(bodies).toHaveLength(1);
  });

  it('has no axe violations, with errors showing', async () => {
    signIn(makeAdmin());
    const { user, container } = renderApp('/admin/events/new');
    await user.click(await screen.findByRole('button', { name: 'Create event' }));
    await expectNoAxeViolations(container);
  });
});

describe('AdminEventEditPage', () => {
  const event = makeEvent({
    id: 'evt-rjn',
    code: 'RJN-27',
    ticketPrice: 149_900,
    totalSeats: 200,
    seatsAvailable: 120,
    description: 'Old text',
  });

  it('starts from the saved event and sends only what changed', async () => {
    mockEvent(event);
    const bodies = mockUpdate(event.id, () =>
      HttpResponse.json({ ...event, ticketPrice: 159_900, description: null }),
    );
    signIn(makeAdmin());
    const { user, location } = renderApp('/admin/events/evt-rjn/edit');

    const price = await screen.findByLabelText('Ticket price (₹)');
    expect(screen.getByRole('heading', { level: 1, name: 'Edit event' })).toBeInTheDocument();
    expect(price).toHaveValue('1499');
    expect(screen.getByLabelText('Event name')).toHaveValue('Raipur Jazz Night');
    expect(screen.getByLabelText('Date')).toHaveValue('2027-02-13');
    expect(screen.getByLabelText('Start time (IST)')).toHaveValue('19:30');
    expect(screen.getByLabelText('Capacity (seats)')).toHaveAccessibleDescription(
      /80 seats are booked/i,
    );
    expect(screen.queryByRole('radio', { name: 'Draft' })).not.toBeInTheDocument();

    await user.clear(price);
    await user.type(price, '1599');
    await user.clear(screen.getByLabelText('Description'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(location().pathname).toBe('/admin/events/evt-rjn'));
    expect(bodies).toEqual([{ ticketPrice: 159_900, description: null }]);
    expect(await screen.findByText('Changes saved.')).toBeInTheDocument();
  });

  it('does not send anything when nothing changed', async () => {
    mockEvent(event);
    const bodies = mockUpdate(event.id, () => HttpResponse.json(event));
    signIn(makeAdmin());
    const { user } = renderApp('/admin/events/evt-rjn/edit');

    await user.click(await screen.findByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByText('Nothing to save: you haven’t changed anything.'),
    ).toBeInTheDocument();
    expect(bodies).toHaveLength(0);
  });

  it('keeps capacity at or above the seats already booked', async () => {
    mockEvent(event);
    const bodies = mockUpdate(event.id, () =>
      errorResponse(409, 'CONFLICT', 'Capacity cannot be lower than the 85 seats already booked'),
    );
    signIn(makeAdmin());
    const { user } = renderApp('/admin/events/evt-rjn/edit');

    const capacity = await screen.findByLabelText('Capacity (seats)');
    await user.clear(capacity);
    await user.type(capacity, '79');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(capacity).toHaveAccessibleDescription(/can’t be lower than the 80 seats already booked/);
    expect(bodies).toHaveLength(0);

    // More seats were booked meanwhile: the server has the final word.
    await user.clear(capacity);
    await user.type(capacity, '82');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(capacity).toHaveAccessibleDescription(/lower than the 85 seats already booked/),
    );
    expect(capacity).toHaveFocus();
    expect(bodies).toEqual([{ totalSeats: 82 }]);
  });

  it('says so when the event does not exist', async () => {
    server.use(
      http.get(`${API}/events/missing`, () => errorResponse(404, 'NOT_FOUND', 'Event not found')),
    );
    signIn(makeAdmin());
    renderApp('/admin/events/missing/edit');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Event not found' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to all events' })).toHaveAttribute(
      'href',
      '/admin',
    );
  });

  it('has no axe violations', async () => {
    mockEvent(event);
    signIn(makeAdmin());
    const { container } = renderApp('/admin/events/evt-rjn/edit');
    await screen.findByLabelText('Ticket price (₹)');
    await expectNoAxeViolations(container);
  });
});
