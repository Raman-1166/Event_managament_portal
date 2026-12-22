import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { sessionStore } from '../auth/sessionStore';
import { expectNoAxeViolations } from '../test/a11y';
import { errorResponse, makeToken, makeUser, pageResponse } from '../test/fixtures';
import { renderApp, signIn } from '../test/render';
import { API, server } from '../test/server';

const mockEmptyLists = () =>
  server.use(
    http.get(`${API}/events`, () => pageResponse([])),
    http.get(`${API}/bookings/me`, () => HttpResponse.json([])),
  );

describe('Route guard', () => {
  it('sends a logged-out visitor to login and back to the page they wanted', async () => {
    const asha = makeUser();
    mockEmptyLists();
    server.use(
      http.post(`${API}/auth/login`, () =>
        HttpResponse.json({ token: makeToken(asha), user: asha }),
      ),
    );
    const { user, location } = renderApp('/bookings');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Welcome back' }),
    ).toBeInTheDocument();
    expect(location().pathname).toBe('/login');
    expect(location().search).toBe('?next=%2Fbookings');

    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-horse');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'My bookings' }),
    ).toBeInTheDocument();
  });

  it('a 401 in the middle of a session goes to login with an explanation and a way back', async () => {
    signIn();
    server.use(
      http.get(`${API}/bookings/me`, () =>
        errorResponse(401, 'UNAUTHORIZED', 'Token has been revoked'),
      ),
    );
    const { location } = renderApp('/bookings');

    expect(
      await screen.findByText('Your session has expired. Please log in again.'),
    ).toBeInTheDocument();
    expect(location().pathname).toBe('/login');
    expect(location().search).toBe('?next=%2Fbookings');
  });

  it('ends the session when the token expires while the app is open', async () => {
    const asha = makeUser();
    signIn(asha, makeToken(asha, { expiresInSeconds: 1 }));
    mockEmptyLists();
    renderApp('/bookings');

    expect(
      await screen.findByText(
        'Your session has expired. Please log in again.',
        {},
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
  });
});

describe('AppLayout', () => {
  it('shows the user and marks the current page in the navigation', async () => {
    signIn(makeUser({ name: 'Asha Verma' }));
    mockEmptyLists();
    renderApp('/bookings');

    await screen.findByRole('heading', { level: 1, name: 'My bookings' });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav).toContainElement(screen.getByRole('link', { name: 'My bookings' }));
    expect(screen.getByRole('link', { name: 'My bookings' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Events' })).not.toHaveAttribute('aria-current');
    expect(screen.getByText('Asha Verma')).toBeInTheDocument();
  });

  it('logs out: revokes the token on the server and returns to login without an "expired" notice', async () => {
    const { token } = signIn();
    mockEmptyLists();
    let authorization: string | null = null;
    server.use(
      http.post(`${API}/auth/logout`, ({ request }) => {
        authorization = request.headers.get('authorization');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user, location } = renderApp('/bookings');

    await user.click(await screen.findByRole('button', { name: 'Log out' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Welcome back' }),
    ).toBeInTheDocument();
    expect(location().pathname).toBe('/login');
    expect(location().search).toBe('');
    await waitFor(() => expect(authorization).toBe(`Bearer ${token}`));
    expect(sessionStore.getSnapshot()).toEqual({ session: null, endReason: 'logout' });
    expect(localStorage.getItem('marquee.session')).toBeNull();
    expect(screen.queryByText(/session has expired/i)).not.toBeInTheDocument();
  });

  it('still logs out locally when the server cannot be reached', async () => {
    signIn();
    mockEmptyLists();
    server.use(http.post(`${API}/auth/logout`, () => HttpResponse.error()));
    const { user } = renderApp('/');

    await user.click(await screen.findByRole('button', { name: 'Log out' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Welcome back' }),
    ).toBeInTheDocument();
    expect(sessionStore.getToken()).toBeNull();
  });

  it('cycles the theme System → Light → Dark → System and remembers it', async () => {
    const { user } = renderApp('/login');
    const toggle = screen.getByRole('button', { name: 'Theme: System' });

    await user.click(toggle);
    expect(toggle).toHaveAccessibleName('Theme: Light');
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    expect(localStorage.getItem('marquee.theme')).toBe('light');

    await user.click(toggle);
    expect(toggle).toHaveAccessibleName('Theme: Dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');

    await user.click(toggle);
    expect(toggle).toHaveAccessibleName('Theme: System');
    expect(document.documentElement).not.toHaveAttribute('data-theme');
    expect(localStorage.getItem('marquee.theme')).toBeNull();
  });

  it('has a skip link to the main content', () => {
    renderApp('/login');
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute(
      'href',
      '#main',
    );
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
  });

  it('shows a not-found page for unknown routes', () => {
    renderApp('/no-such-page');
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to events' })).toHaveAttribute('href', '/');
    expect(document.title).toBe('Page not found · Marquee');
  });

  it('moves focus to the new page heading after navigation', async () => {
    signIn();
    mockEmptyLists();
    const { user } = renderApp('/');
    await screen.findByRole('heading', { level: 1, name: /what.s on/i });

    await user.click(screen.getByRole('link', { name: 'My bookings' }));

    const heading = await screen.findByRole('heading', { level: 1, name: 'My bookings' });
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it('has no axe violations (signed-in shell)', async () => {
    signIn();
    mockEmptyLists();
    renderApp('/bookings');
    await screen.findByRole('heading', { name: 'No bookings yet' });
    await expectNoAxeViolations();
  });
});
