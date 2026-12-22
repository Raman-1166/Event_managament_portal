import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { sessionStore } from '../auth/sessionStore';
import {
  errorResponse,
  makeBooking,
  makeEvent,
  makeToken,
  makeUser,
  pageResponse,
} from '../test/fixtures';
import { API, server } from '../test/server';
import { login, logout } from './auth';
import { cancelBooking, getMyBookings } from './bookings';
import { ApiError } from './errors';
import { bookTickets, getEvent, listEvents } from './events';

describe('API client', () => {
  it('sends the session token as a Bearer token', async () => {
    const user = makeUser();
    const token = makeToken(user);
    sessionStore.start(token, user);
    let authorization: string | null = null;
    server.use(
      http.get(`${API}/events/e1`, ({ request }) => {
        authorization = request.headers.get('authorization');
        return HttpResponse.json(makeEvent({ id: 'e1' }));
      }),
    );

    await getEvent('e1');
    expect(authorization).toBe(`Bearer ${token}`);
  });

  it('sends no Authorization header when logged out', async () => {
    let authorization: string | null = 'unset';
    server.use(
      http.post(`${API}/auth/login`, ({ request }) => {
        authorization = request.headers.get('authorization');
        return HttpResponse.json({ token: makeToken(), user: makeUser() });
      }),
    );
    await login({ email: 'a@example.com', password: 'secret-pass' });
    expect(authorization).toBeNull();
  });

  it('turns the error envelope into an ApiError', async () => {
    server.use(
      http.post(`${API}/auth/login`, () =>
        errorResponse(400, 'VALIDATION_ERROR', 'Invalid email', [
          { path: 'email', message: 'Invalid email' },
        ]),
      ),
    );
    const error = await login({ email: 'x', password: 'y' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Invalid email',
      details: [{ path: 'email', message: 'Invalid email' }],
    });
    expect((error as ApiError).fieldErrors()).toEqual({ email: 'Invalid email' });
  });

  it('gives a friendly message for server failures without an envelope (e.g. a proxy 502 page)', async () => {
    server.use(
      http.get(
        `${API}/events/e1`,
        () => new HttpResponse('<html>Bad gateway</html>', { status: 502 }),
      ),
    );
    const error = (await getEvent('e1').catch((e: unknown) => e)) as ApiError;
    expect(error).toMatchObject({ status: 502, code: 'HTTP_502' });
    expect(error.message).toMatch(/something went wrong on our side/i);
    expect(error.outcomeUnknown).toBe(true);
  });

  it('reports network failures as status 0 with an unknown outcome', async () => {
    server.use(http.get(`${API}/events/e1`, () => HttpResponse.error()));
    const error = (await getEvent('e1').catch((e: unknown) => e)) as ApiError;
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
    expect(error.message).toMatch(/couldn.t reach the server/i);
    expect(error.outcomeUnknown).toBe(true);
  });

  it('a definitive 4xx is not an unknown outcome', async () => {
    server.use(
      http.get(`${API}/events/e1`, () => errorResponse(404, 'NOT_FOUND', 'Event not found')),
    );
    const error = (await getEvent('e1').catch((e: unknown) => e)) as ApiError;
    expect(error.outcomeUnknown).toBe(false);
  });

  it('ends the session as "expired" when the current token gets a 401', async () => {
    const user = makeUser();
    sessionStore.start(makeToken(user), user);
    server.use(
      http.get(`${API}/bookings/me`, () =>
        errorResponse(401, 'UNAUTHORIZED', 'Token has been revoked'),
      ),
    );

    await expect(getMyBookings()).rejects.toMatchObject({ status: 401 });
    expect(sessionStore.getSnapshot()).toEqual({ session: null, endReason: 'expired' });
  });

  it('ignores a late 401 for an old token after the user logged in again', async () => {
    const user = makeUser();
    const oldToken = makeToken(user);
    const newToken = makeToken(user);
    sessionStore.start(oldToken, user);

    let arrived!: () => void;
    const reachedServer = new Promise<void>((resolve) => (arrived = resolve));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.get(`${API}/events/e1`, async () => {
        arrived();
        await gate;
        return errorResponse(401, 'UNAUTHORIZED', 'Token has been revoked');
      }),
    );

    const pending = getEvent('e1'); // leaves with the old token
    await reachedServer;
    sessionStore.start(newToken, user); // the user logs in again while it is in flight
    release();

    await expect(pending).rejects.toMatchObject({ status: 401 });
    expect(sessionStore.getToken()).toBe(newToken);
  });

  it('logout sends the token it is given (the session may already be cleared locally)', async () => {
    let authorization: string | null = null;
    server.use(
      http.post(`${API}/auth/logout`, ({ request }) => {
        authorization = request.headers.get('authorization');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await logout('tok-123');
    expect(authorization).toBe('Bearer tok-123');
  });
});

describe('events API', () => {
  it('reads the page from the pagination headers', async () => {
    let url: URL | undefined;
    server.use(
      http.get(`${API}/events`, ({ request }) => {
        url = new URL(request.url);
        return pageResponse([makeEvent(), makeEvent()], { page: 2, pageSize: 2, total: 5 });
      }),
    );

    const page = await listEvents('/events', { page: 2, pageSize: 2, sort: '-ticketPrice' });
    expect(url?.searchParams.get('page')).toBe('2');
    expect(url?.searchParams.get('pageSize')).toBe('2');
    expect(url?.searchParams.get('sort')).toBe('-ticketPrice');
    expect(page).toMatchObject({ total: 5, page: 2, pageSize: 2, totalPages: 3 });
    expect(page.items).toHaveLength(2);
  });

  it('falls back sensibly when the headers are missing', async () => {
    server.use(http.get(`${API}/events/search`, () => HttpResponse.json([makeEvent()])));
    const page = await listEvents('/events/search', { page: 1, pageSize: 12, name: 'jazz' });
    expect(page).toMatchObject({ total: 1, page: 1, pageSize: 12, totalPages: 1 });
  });

  it('books with an Idempotency-Key and reports replays', async () => {
    const booking = makeBooking({ eventId: 'e1', tickets: 3 });
    let seen: { key: string | null; body: unknown } | undefined;
    server.use(
      http.post(`${API}/events/e1/book`, async ({ request }) => {
        seen = { key: request.headers.get('idempotency-key'), body: await request.json() };
        return HttpResponse.json(booking, {
          status: 201,
          headers: { 'Idempotent-Replayed': 'true' },
        });
      }),
    );

    const result = await bookTickets('e1', 3, 'key-abc');
    expect(seen).toEqual({ key: 'key-abc', body: { tickets: 3 } });
    expect(result).toEqual({ booking, replayed: true });
  });

  it('a first-time booking is not a replay', async () => {
    server.use(
      http.post(`${API}/events/e1/book`, () => HttpResponse.json(makeBooking(), { status: 201 })),
    );
    expect((await bookTickets('e1', 1, 'key-1')).replayed).toBe(false);
  });

  it('encodes ids in paths', async () => {
    let path = '';
    server.use(
      http.post(`${API}/bookings/:id/cancel`, ({ request }) => {
        path = new URL(request.url).pathname;
        return HttpResponse.json(makeBooking({ status: 'CANCELLED' }));
      }),
    );
    await cancelBooking('a/b');
    expect(path).toBe('/api/bookings/a%2Fb/cancel');
  });
});
