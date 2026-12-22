import { screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { EventDto } from '../api/types';
import { expectNoAxeViolations } from '../test/a11y';
import { daysFromNow, errorResponse, makeEvent, NOW, pageResponse } from '../test/fixtures';
import { renderApp, signIn } from '../test/render';
import { API, server } from '../test/server';

const pageOf = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) =>
    makeEvent({ name: `Event ${from + i}`, dateTime: daysFromNow(from + i) }),
  );

type Respond = (url: URL) => Response | Promise<Response>;

/** Mocks both list endpoints and records every request URL. */
function mockLists(respond: Respond = () => pageResponse(pageOf(1, 12), { total: 30 })) {
  const requests: URL[] = [];
  const handler = async ({ request }: { request: Request }) => {
    const url = new URL(request.url);
    requests.push(url);
    return respond(url);
  };
  server.use(http.get(`${API}/events`, handler), http.get(`${API}/events/search`, handler));
  return requests;
}

const lastRequest = (requests: URL[]) => requests[requests.length - 1] as URL;

describe('EventsPage', () => {
  it('shows the first page of upcoming events', async () => {
    signIn();
    const jazz: EventDto = makeEvent({
      id: 'jazz-1',
      name: 'Raipur Jazz Night',
      ticketPrice: 149_900,
      seatsAvailable: 3,
      totalSeats: 200,
    });
    const requests = mockLists(() => pageResponse([jazz, ...pageOf(2, 11)], { total: 30 }));
    renderApp('/');

    const card = await screen.findByRole('article', { name: 'Raipur Jazz Night' });
    expect(within(card).getByText('₹1,499')).toBeInTheDocument();
    expect(within(card).getByText('Only 3 seats left')).toBeInTheDocument();
    expect(within(card).getByText(/13 Feb 2027/)).toBeInTheDocument();
    expect(within(card).getByText(/Pandit Deendayal Upadhyay Auditorium/)).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Raipur Jazz Night' })).toHaveAttribute(
      'href',
      '/events/jazz-1',
    );
    expect(screen.getByText('Showing 1–12 of 30 events')).toBeInTheDocument();

    expect(requests).toHaveLength(1);
    expect(requests[0]?.pathname).toBe('/api/events');
    expect(Object.fromEntries(requests[0]?.searchParams ?? [])).toEqual({
      page: '1',
      pageSize: '12',
      status: 'PUBLISHED', // the guest list is the same for admins (who could otherwise see drafts)
    });
  });

  it('pages through results with real links', async () => {
    signIn();
    const requests = mockLists((url) => {
      const page = Number(url.searchParams.get('page'));
      return pageResponse(page === 2 ? pageOf(13, 12) : pageOf(1, 12), { page, total: 30 });
    });
    const { user, location } = renderApp('/');

    expect(await screen.findByText('Showing 1–12 of 30 events')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Previous page' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Next page' }));

    expect(await screen.findByText('Showing 13–24 of 30 events')).toBeInTheDocument();
    expect(location().search).toBe('?page=2');
    expect(lastRequest(requests).searchParams.get('page')).toBe('2');
    expect(screen.getByRole('link', { name: 'Previous page' })).toHaveAttribute('href', '/');
  });

  it('searches by name, keeping results upcoming', async () => {
    signIn();
    const requests = mockLists((url) =>
      url.pathname.endsWith('/search')
        ? pageResponse([makeEvent({ name: 'Jazz on the Lake' })])
        : pageResponse(pageOf(1, 12), { total: 30 }),
    );
    const { user, location } = renderApp('/');
    await screen.findByText(/showing/i);

    await user.type(screen.getByRole('searchbox', { name: 'Search by event name' }), 'jazz');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByRole('article', { name: 'Jazz on the Lake' })).toBeInTheDocument();
    expect(location().search).toBe('?q=jazz');
    const last = lastRequest(requests);
    expect(last.pathname).toBe('/api/events/search');
    expect(last.searchParams.get('name')).toBe('jazz');
    expect(last.searchParams.get('dateFrom')).toBe(NOW.toISOString());
    expect(last.searchParams.get('page')).toBe('1');
    expect(screen.getByText('1 event')).toBeInTheDocument();
  });

  it('filters by category from page 1', async () => {
    signIn();
    const requests = mockLists();
    const { user, location } = renderApp('/?page=2');
    await screen.findByText(/showing/i);

    await user.click(screen.getByRole('radio', { name: 'Sports' }));

    await waitFor(() => expect(location().search).toBe('?category=sports'));
    await waitFor(() => expect(lastRequest(requests).searchParams.get('category')).toBe('sports'));
    expect(lastRequest(requests).searchParams.get('page')).toBe('1');
    expect(screen.getByRole('radio', { name: 'Sports' })).toBeChecked();
  });

  it('sorts', async () => {
    signIn();
    const requests = mockLists();
    const { user, location } = renderApp('/');
    await screen.findByText(/showing/i);

    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Sort by' }),
      'Price: high to low',
    );

    await waitFor(() => expect(location().search).toBe('?sort=-ticketPrice'));
    await waitFor(() =>
      expect(lastRequest(requests).searchParams.get('sort')).toBe('-ticketPrice'),
    );
    expect(lastRequest(requests).pathname).toBe('/api/events');
  });

  it('filters by price in rupees (sent in paise) and rejects an inverted range', async () => {
    signIn();
    const requests = mockLists();
    const { user, location } = renderApp('/');
    await screen.findByText(/showing/i);

    await user.click(screen.getByRole('button', { name: /more filters/i }));
    const min = screen.getByLabelText('Min price (₹)');
    const max = screen.getByLabelText('Max price (₹)');
    await user.type(min, '500');
    await user.type(max, '100');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));

    expect(max).toHaveAccessibleDescription(/max price must be at least the min price/i);
    expect(max).toHaveAttribute('aria-invalid', 'true');
    expect(location().search).toBe('');
    expect(requests).toHaveLength(1);

    await user.clear(max);
    await user.type(max, '2000');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => expect(location().search).toBe('?min=500&max=2000'));
    await waitFor(() => expect(lastRequest(requests).searchParams.get('minPrice')).toBe('50000'));
    expect(lastRequest(requests).searchParams.get('maxPrice')).toBe('200000');
    expect(screen.getByRole('button', { name: 'More filters (2)' })).toBeInTheDocument();
  });

  it('offers to clear filters when nothing matches', async () => {
    signIn();
    const requests = mockLists((url) =>
      url.pathname.endsWith('/search')
        ? pageResponse([], { total: 0 })
        : pageResponse(pageOf(1, 3)),
    );
    const { user, location } = renderApp('/?q=zzz&category=theatre');

    expect(
      await screen.findByRole('heading', { name: 'No events match your search' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));

    await waitFor(() => expect(location().search).toBe(''));
    expect(await screen.findByRole('article', { name: 'Event 1' })).toBeInTheDocument();
    expect(lastRequest(requests).pathname).toBe('/api/events');
    expect(screen.getByRole('searchbox', { name: 'Search by event name' })).toHaveValue('');
  });

  it('lets the user clear an active search that has results, keeping the sort', async () => {
    signIn();
    const requests = mockLists((url) =>
      url.pathname.endsWith('/search')
        ? pageResponse([makeEvent({ name: 'Jazz on the Lake' })])
        : pageResponse(pageOf(1, 12), { total: 30 }),
    );
    const { user, location } = renderApp('/?q=jazz&sort=ticketPrice');

    expect(await screen.findByRole('article', { name: 'Jazz on the Lake' })).toBeInTheDocument();
    // A link (it goes to a URL), outside the live region so it is not announced with the count.
    const clear = screen.getByRole('link', { name: 'Clear filters' });
    expect(within(screen.getByRole('status')).queryByRole('link')).not.toBeInTheDocument();
    await user.click(clear);

    await waitFor(() => expect(location().search).toBe('?sort=ticketPrice'));
    expect(await screen.findByRole('article', { name: 'Event 1' })).toBeInTheDocument();
    expect(lastRequest(requests).pathname).toBe('/api/events');
    expect(screen.getByRole('searchbox', { name: 'Search by event name' })).toHaveValue('');
    expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument();
  });

  it('says when there are no upcoming events at all', async () => {
    signIn();
    mockLists(() => pageResponse([], { total: 0 }));
    renderApp('/');
    expect(
      await screen.findByRole('heading', { name: 'No upcoming events yet' }),
    ).toBeInTheDocument();
  });

  it('shows an error with a working retry', async () => {
    signIn();
    let fail = true;
    mockLists(() =>
      fail
        ? errorResponse(500, 'INTERNAL_ERROR', 'Internal server error')
        : pageResponse(pageOf(1, 2)),
    );
    const { user } = renderApp('/');

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn.t load events/i);
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('article', { name: 'Event 1' })).toBeInTheDocument();
  });

  it('never shows results of an older, slower request', async () => {
    signIn();
    mockLists(async (url) => {
      const name = url.searchParams.get('name');
      if (name === 'slow') {
        await delay(150);
        return pageResponse([makeEvent({ name: 'Slow result' })]);
      }
      return pageResponse([makeEvent({ name: name === 'fast' ? 'Fast result' : 'Initial' })]);
    });
    const { user } = renderApp('/');
    await screen.findByRole('article', { name: 'Initial' });

    const search = screen.getByRole('searchbox', { name: 'Search by event name' });
    await user.type(search, 'slow');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.clear(search);
    await user.type(search, 'fast');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByRole('article', { name: 'Fast result' })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(screen.queryByRole('article', { name: 'Slow result' })).not.toBeInTheDocument();
  });

  it('restores the form from a shared URL', async () => {
    signIn();
    const requests = mockLists();
    renderApp('/?q=rock&category=concert&page=2');

    await screen.findByText(/showing/i);
    expect(screen.getByRole('searchbox', { name: 'Search by event name' })).toHaveValue('rock');
    expect(screen.getByRole('radio', { name: 'Concerts' })).toBeChecked();
    const first = requests[0] as URL;
    expect(first.pathname).toBe('/api/events/search');
    expect(first.searchParams.get('name')).toBe('rock');
    expect(first.searchParams.get('category')).toBe('concert');
    expect(first.searchParams.get('page')).toBe('2');
  });

  it('remembers the list query for the "All events" link on the detail page', async () => {
    signIn();
    const event = makeEvent({ id: 'e1', name: 'Jazz on the Lake' });
    mockLists(() => pageResponse([event]));
    server.use(http.get(`${API}/events/e1`, () => HttpResponse.json(event)));
    const { user } = renderApp('/?q=jazz');

    await user.click(await screen.findByRole('link', { name: 'Jazz on the Lake' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Jazz on the Lake' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All events' })).toHaveAttribute('href', '/?q=jazz');
  });

  it('has no axe violations', async () => {
    signIn();
    mockLists();
    renderApp('/');
    await screen.findByText(/showing/i);
    await expectNoAxeViolations();
  });
});
