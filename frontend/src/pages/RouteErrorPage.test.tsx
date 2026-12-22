import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../AppProviders';
import { routes } from '../routes';
import { expectNoAxeViolations } from '../test/a11y';
import { NOW } from '../test/fixtures';

function Boom(): never {
  throw new Error('render failed for token eyJhbGciOiJIUzI1NiJ9.secret');
}

/** The real route tree, plus one page that crashes while rendering. */
function renderCrash() {
  const [root, ...rest] = routes;
  // Narrows to a layout (non-index) route, the only kind that can have children.
  if (!root || root.index) throw new Error('expected the root layout route first');
  const router = createMemoryRouter(
    [
      { ...root, children: [...(root.children ?? []), { path: 'boom', element: <Boom /> }] },
      ...rest,
    ],
    { initialEntries: ['/boom'] },
  );
  return render(
    <AppProviders clock={{ now: () => new Date(NOW) }}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

describe('RouteErrorPage', () => {
  it('replaces a page that crashed while rendering with a way out, without the error details', async () => {
    // React and the router report the thrown error on the console; keep the test output clean.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { container } = renderCrash();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Something went wrong' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to events' })).toHaveAttribute('href', '/');
    expect(document.title).toBe('Something went wrong · Marquee');
    // Never echo the exception: messages can carry tokens or internal details.
    expect(screen.queryByText(/render failed|eyJ/)).not.toBeInTheDocument();
    await expectNoAxeViolations(container);
  });
});
