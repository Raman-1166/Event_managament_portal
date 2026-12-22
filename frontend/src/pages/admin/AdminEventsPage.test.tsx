import { screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';
import type { EventDto } from '../../api/types';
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

const EVENTS: EventDto[] = [
  makeEvent({
    id: 'evt-dlc',
    name: 'Diwali Lights Concert',
    code: 'DLC-26',
    status: 'COMPLETED',
    dateTime: daysFromNow(-60),
    totalSeats: 500,
    seatsAvailable: 120,
  }),
  makeEvent({
    id: 'evt-bfn',
    name: 'Bastar Folk Night',
    code: 'BFN-27',
    status: 'PUBLISHED',
    dateTime: daysFromNow(-1),
  }),
  makeEvent({
    id: 'evt-rjn',
    name: 'Raipur Jazz Night',
    code: 'RJN-27',
    status: 'PUBLISHED',
    totalSeats: 200,
    seatsAvailable: 120,
  }),
  makeEvent({
    id: 'evt-nye',
    name: 'New Year’s Eve Gala',
    code: 'NYE-27',
    status: 'DRAFT',
    dateTime: daysFromNow(350),
    totalSeats: 300,
    seatsAvailable: 300,
  }),
];

function mockList(respond: () => Response = () => pageResponse(EVENTS, { pageSize: 20 })) {
  const requests: URL[] = [];
  server.use(
    http.get(`${API}/events/search`, ({ request }) => {
      requests.push(new URL(request.url));
      return respond();
    }),
  );
  return requests;
}

describe('AdminEventsPage', () => {
  it('is for admins only: a user gets an explanation, no Admin tab, and no admin request', async () => {
    const requests = mockList();
    signIn(); // role USER
    renderApp('/admin');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Admins only' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to events' })).toHaveAttribute('href', '/');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
    expect(requests).toHaveLength(0);
  });

  it('lists events of every status and date, with what each one needs', async () => {
    const requests = mockList();
    signIn(makeAdmin());
    renderApp('/admin');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Manage events' }),
    ).toBeInTheDocument();
    expect(await screen.findAllByRole('article')).toHaveLength(4);
    expect(requests[0]?.pathname).toBe('/api/events/search');
    expect(Object.fromEntries(requests[0]?.searchParams ?? [])).toEqual({
      page: '1',
      pageSize: '20',
    });

    const jazz = screen.getByRole('article', { name: 'Raipur Jazz Night' });
    expect(within(jazz).getByText('Published')).toBeInTheDocument();
    expect(within(jazz).getByText('RJN-27')).toBeInTheDocument();
    expect(within(jazz).getByText('80 of 200 booked')).toBeInTheDocument();
    expect(within(jazz).getByText('₹1,499')).toBeInTheDocument();
    expect(within(jazz).getByText('Sat, 13 Feb 2027, 7:30 pm IST')).toBeInTheDocument();
    expect(within(jazz).getByRole('link', { name: 'Raipur Jazz Night' })).toHaveAttribute(
      'href',
      '/admin/events/evt-rjn',
    );

    const gala = screen.getByRole('article', { name: 'New Year’s Eve Gala' });
    expect(within(gala).getByText('Draft')).toBeInTheDocument();
    const diwali = screen.getByRole('article', { name: 'Diwali Lights Concert' });
    expect(within(diwali).getByText('Completed')).toBeInTheDocument();
    const folk = screen.getByRole('article', { name: 'Bastar Folk Night' });
    expect(within(folk).getByText(/started: ready to mark as completed/i)).toBeInTheDocument();

    expect(screen.getByRole('status')).toHaveTextContent('4 events');
    expect(screen.getByRole('link', { name: 'New event' })).toHaveAttribute(
      'href',
      '/admin/events/new',
    );
  });

  it('filters by status and searches by name, starting again from page 1', async () => {
    const requests = mockList();
    signIn(makeAdmin());
    const { user, location } = renderApp('/admin?page=2');
    await screen.findAllByRole('article');

    await user.click(screen.getByRole('radio', { name: 'Drafts' }));
    await waitFor(() => expect(location().search).toBe('?status=DRAFT'));
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('status')).toBe('DRAFT'));
    expect(requests.at(-1)?.searchParams.get('page')).toBe('1');

    await user.type(screen.getByRole('searchbox', { name: 'Search by event name' }), 'gala');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(location().search).toBe('?q=gala&status=DRAFT'));
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('name')).toBe('gala'));

    await user.click(screen.getByRole('link', { name: 'Clear filters' }));
    await waitFor(() => expect(location().search).toBe(''));
  });

  it('sorts, and pages with real links that keep the filters', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => makeEvent({ name: `Event ${i + 1}` }));
    const requests = mockList(() => pageResponse(twenty, { pageSize: 20, total: 45 }));
    signIn(makeAdmin());
    const { user, location } = renderApp('/admin?status=PUBLISHED');
    await screen.findAllByRole('article');

    expect(screen.getByRole('status')).toHaveTextContent('Showing 1–20 of 45 events');
    expect(screen.getByRole('link', { name: 'Next page' })).toHaveAttribute(
      'href',
      '/admin?status=PUBLISHED&page=2',
    );

    await user.selectOptions(screen.getByLabelText('Sort by'), '-createdAt');
    await waitFor(() => expect(location().search).toBe('?status=PUBLISHED&sort=-createdAt'));
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('sort')).toBe('-createdAt'));
  });

  it('has helpful empty states', async () => {
    mockList(() => pageResponse([], { pageSize: 20, total: 0 }));
    signIn(makeAdmin());
    const { user, location } = renderApp('/admin?q=zzz&status=DRAFT');

    expect(await screen.findByRole('heading', { name: 'No events match' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(location().search).toBe(''));

    expect(await screen.findByRole('heading', { name: 'No events yet' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create the first event' })).toHaveAttribute(
      'href',
      '/admin/events/new',
    );
  });

  it('shows a load error with a working retry', async () => {
    let fail = true;
    mockList(() =>
      fail
        ? errorResponse(500, 'INTERNAL', 'Database is down')
        : pageResponse(EVENTS, { pageSize: 20 }),
    );
    signIn(makeAdmin());
    const { user } = renderApp('/admin');

    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t load events');
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findAllByRole('article')).toHaveLength(4);
  });

  it('shows the Admin tab to admins and marks it as the current page', async () => {
    mockList();
    signIn(makeAdmin());
    renderApp('/admin');
    await screen.findAllByRole('article');

    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Admin' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: 'Events' })).not.toHaveAttribute('aria-current');
  });

  it('sends /admin/events to the list', async () => {
    mockList();
    signIn(makeAdmin());
    const { location } = renderApp('/admin/events');
    await waitFor(() => expect(location().pathname).toBe('/admin'));
  });

  it('has no axe violations', async () => {
    mockList();
    signIn(makeAdmin());
    const { container } = renderApp('/admin');
    await screen.findAllByRole('article');
    await expectNoAxeViolations(container);
  });
});
