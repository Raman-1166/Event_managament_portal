import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { sessionStore } from '../auth/sessionStore';
import { expectNoAxeViolations } from '../test/a11y';
import { errorResponse, makeToken, makeUser, pageResponse } from '../test/fixtures';
import { renderApp, signIn } from '../test/render';
import { API, server } from '../test/server';

const asha = makeUser();

function mockLogin(respond: () => Response) {
  const bodies: unknown[] = [];
  server.use(
    http.post(`${API}/auth/login`, async ({ request }) => {
      bodies.push(await request.json());
      return respond();
    }),
  );
  return bodies;
}

const mockEmptyLists = () =>
  server.use(
    http.get(`${API}/events`, () => pageResponse([])),
    http.get(`${API}/bookings/me`, () => HttpResponse.json([])),
  );

describe('LoginPage', () => {
  it('validates both fields before calling the API, and focuses the first problem', async () => {
    const bodies = mockLogin(() => HttpResponse.json({}));
    const { user } = renderApp('/login');

    await user.click(screen.getByRole('button', { name: 'Log in' }));

    const email = screen.getByLabelText('Email');
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAccessibleDescription(/enter your email address/i);
    expect(email).toHaveFocus();
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(/enter your password/i);
    expect(bodies).toHaveLength(0);
  });

  it('rejects an email without an @ before calling the API', async () => {
    const bodies = mockLogin(() => HttpResponse.json({}));
    const { user } = renderApp('/login');
    await user.type(screen.getByLabelText('Email'), 'asha.example.com');
    await user.type(screen.getByLabelText('Password'), 'whatever-123');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(
      /enter a valid email address/i,
    );
    expect(bodies).toHaveLength(0);
  });

  it('shows the server message for bad credentials, keeps the email and clears the password', async () => {
    mockLogin(() => errorResponse(401, 'UNAUTHORIZED', 'Invalid email or password'));
    const { user } = renderApp('/login');

    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
    expect(screen.getByLabelText('Email')).toHaveValue('asha@example.com');
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(sessionStore.getSnapshot()).toEqual({ session: null, endReason: null });
    expect(screen.queryByText(/session has expired/i)).not.toBeInTheDocument();
  });

  it('logs in and continues to the page from ?next=', async () => {
    const token = makeToken(asha);
    const bodies = mockLogin(() => HttpResponse.json({ token, user: asha }));
    mockEmptyLists();
    const { user, location } = renderApp('/login?next=%2Fbookings');

    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-horse');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'My bookings' }),
    ).toBeInTheDocument();
    expect(location().pathname).toBe('/bookings');
    expect(bodies).toEqual([{ email: 'asha@example.com', password: 'correct-horse' }]);
    expect(sessionStore.getToken()).toBe(token);
  });

  it('never follows ?next= to another site', async () => {
    mockLogin(() => HttpResponse.json({ token: makeToken(asha), user: asha }));
    mockEmptyLists();
    const { user, location } = renderApp('/login?next=%2F%2Fevil.example%2Fphish');

    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-horse');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: /what.s on/i }),
    ).toBeInTheDocument();
    expect(location().pathname).toBe('/');
  });

  it('explains rate limiting', async () => {
    mockLogin(() =>
      errorResponse(429, 'TOO_MANY_REQUESTS', 'Too many attempts. Please try again later.'),
    );
    const { user } = renderApp('/login');
    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many attempts. Please try again later.',
    );
  });

  it('explains a network failure', async () => {
    mockLogin(() => HttpResponse.error());
    const { user } = renderApp('/login');
    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-horse');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn.t reach the server/i);
  });

  it('sends a logged-in user to the events page', async () => {
    signIn();
    mockEmptyLists();
    const { location } = renderApp('/login');
    expect(
      await screen.findByRole('heading', { level: 1, name: /what.s on/i }),
    ).toBeInTheDocument();
    expect(location().pathname).toBe('/');
  });

  it('says so when the previous session expired', () => {
    signIn();
    sessionStore.end('expired');
    renderApp('/login');
    expect(screen.getByText('Your session has expired. Please log in again.')).toBeInTheDocument();
  });

  it('can reveal the password', async () => {
    const { user } = renderApp('/login');
    const password = screen.getByLabelText('Password');
    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(password).toHaveAttribute('type', 'password');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await user.click(toggle);
    expect(password).toHaveAttribute('type', 'text');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
  });

  it('links to registration and keeps ?next=', () => {
    renderApp('/login?next=%2Fbookings');
    expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute(
      'href',
      '/register?next=%2Fbookings',
    );
  });

  it('sets the page title', () => {
    renderApp('/login');
    expect(document.title).toBe('Log in · Marquee');
  });

  it('leaves email and password empty with autofill disabled when returning after logout', async () => {
    const token = makeToken(asha);
    mockLogin(() => HttpResponse.json({ token, user: asha }));
    mockEmptyLists();
    server.use(http.post(`${API}/auth/logout`, () => new HttpResponse(null, { status: 204 })));

    const { user, location } = renderApp('/login');
    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-horse');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: /what.s on/i }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Log out' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Welcome back' }),
    ).toBeInTheDocument();
    expect(location().pathname).toBe('/login');

    const emailInput = screen.getByLabelText('Email');
    const passwordInput = screen.getByLabelText('Password');
    expect(emailInput).toHaveValue('');
    expect(passwordInput).toHaveValue('');
    expect(emailInput).toHaveAttribute('autocomplete', 'off');
    expect(passwordInput).toHaveAttribute('autocomplete', 'new-password');
    expect(emailInput.closest('form')).toHaveAttribute('autocomplete', 'off');
  });

  it('has no axe violations', async () => {
    renderApp('/login');
    await expectNoAxeViolations();
  });
});
