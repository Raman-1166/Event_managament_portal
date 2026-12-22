import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
// RouterProvider comes from 'react-router', not 'react-router/dom', on purpose: under Vitest the CJS
// 'react-router/dom' build require()s 'react-router', which Node 22 resolves to the ESM build
// ("module-sync"), so it would provide a different router context than the one the app's hooks read
// ("useNavigate() may be used only in the context of a <Router>"). The browser bundle is unaffected.
import { createMemoryRouter, RouterProvider } from 'react-router';
import { AppProviders } from '../AppProviders';
import type { AuthUser } from '../api/types';
import { sessionStore } from '../auth/sessionStore';
import { routes } from '../routes';
import { makeToken, makeUser, NOW } from './fixtures';

export function signIn(user: AuthUser = makeUser(), token = makeToken(user)) {
  sessionStore.start(token, user);
  return { user, token };
}

interface RenderAppOptions {
  /** The app's clock (default: the fixed NOW from fixtures). */
  now?: Date;
}

/** Renders the real route tree at `path`, with the real providers and a fixed clock. */
export function renderApp(path = '/', { now = NOW }: RenderAppOptions = {}) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  const utils = render(
    <AppProviders clock={{ now: () => new Date(now) }}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  const location = () => router.state.location;
  return { ...utils, router, user, location };
}
