import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { sessionStore } from '../auth/sessionStore';
import { expectNoAxeViolations } from '../test/a11y';
import { errorResponse, makeToken, makeUser, pageResponse } from '../test/fixtures';
import { renderApp } from '../test/render';
import { API, server } from '../test/server';

function mockRegister(respond: () => Response) {
  const bodies: unknown[] = [];
  server.use(
    http.post(`${API}/auth/register`, async ({ request }) => {
      bodies.push(await request.json());
      return respond();
    }),
  );
  return bodies;
}

describe('RegisterPage', () => {
  it('checks name, email and the 72-byte password limit (bcrypt) before calling the API', async () => {
    const bodies = mockRegister(() => HttpResponse.json({}));
    const { user } = renderApp('/register');

    await user.type(screen.getByLabelText('Email'), 'not-an-email');
    await user.type(screen.getByLabelText('Password'), 'é'.repeat(37)); // 37 characters, 74 bytes
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(screen.getByLabelText('Full name')).toHaveAccessibleDescription(/enter your name/i);
    expect(screen.getByLabelText('Full name')).toHaveFocus();
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(
      /enter a valid email address/i,
    );
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(/too long/i);
    expect(bodies).toHaveLength(0);
  });

  it('requires at least 8 characters', async () => {
    mockRegister(() => HttpResponse.json({}));
    const { user } = renderApp('/register');
    await user.type(screen.getByLabelText('Full name'), 'Ravi Kumar');
    await user.type(screen.getByLabelText('Email'), 'ravi@example.com');
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(/at least 8 characters/i);
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows "already registered" on the email field with a way to log in', async () => {
    mockRegister(() => errorResponse(409, 'CONFLICT', 'Email is already registered'));
    const { user } = renderApp('/register');

    await user.type(screen.getByLabelText('Full name'), 'Ravi Kumar');
    await user.type(screen.getByLabelText('Email'), 'ravi@example.com');
    await user.type(screen.getByLabelText('Password'), 'long-enough-1');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    const email = screen.getByLabelText('Email');
    await waitFor(() => expect(email).toHaveAccessibleDescription(/email is already registered/i));
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('link', { name: 'Log in instead' })).toHaveAttribute('href', '/login');
  });

  it('puts server validation details on the matching fields', async () => {
    mockRegister(() =>
      errorResponse(400, 'VALIDATION_ERROR', 'Password must not contain your email', [
        { path: 'password', message: 'Password must not contain your email' },
      ]),
    );
    const { user } = renderApp('/register');
    await user.type(screen.getByLabelText('Full name'), 'Ravi Kumar');
    await user.type(screen.getByLabelText('Email'), 'ravi@example.com');
    await user.type(screen.getByLabelText('Password'), 'ravi@example.com1');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() =>
      expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(
        /must not contain your email/i,
      ),
    );
  });

  it('creates the account, signs in and opens the events page', async () => {
    const ravi = makeUser({ id: 'user-2', name: 'Ravi Kumar', email: 'ravi@example.com' });
    const token = makeToken(ravi);
    const bodies = mockRegister(() => HttpResponse.json({ token, user: ravi }, { status: 201 }));
    server.use(http.get(`${API}/events`, () => pageResponse([])));
    const { user, location } = renderApp('/register');

    await user.type(screen.getByLabelText('Full name'), '  Ravi Kumar ');
    await user.type(screen.getByLabelText('Email'), 'ravi@example.com');
    await user.type(screen.getByLabelText('Password'), 'long-enough-1');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: /what.s on/i }),
    ).toBeInTheDocument();
    expect(location().pathname).toBe('/');
    expect(bodies).toEqual([
      { name: 'Ravi Kumar', email: 'ravi@example.com', password: 'long-enough-1' },
    ]);
    expect(sessionStore.getToken()).toBe(token);
    expect(screen.getByText('Ravi Kumar')).toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    renderApp('/register');
    await expectNoAxeViolations();
  });
});
