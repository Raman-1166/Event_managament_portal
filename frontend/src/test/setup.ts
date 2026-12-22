import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { sessionStore } from '../auth/sessionStore';
import { server } from './server';

// jsdom has no layout: React Router's <ScrollRestoration> would log "Not implemented: window.scrollTo"
// and crash on scrollIntoView. Plain no-op functions (not vi.fn) so restoreMocks never removes them.
window.scrollTo = () => undefined;
Element.prototype.scrollIntoView = () => undefined;
// axe-core probes canvas support; jsdom has none and would log "Not implemented: getContext()".
HTMLCanvasElement.prototype.getContext = () => null;

// Every request must be mocked explicitly: an unexpected call fails the test instead of hitting a network.
// (MSW 3 renamed the option: `onUnhandledRequest` -> `onUnhandledFrame`.)
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));

afterEach(() => {
  cleanup();
  server.resetHandlers();
  sessionStore.reset();
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.title = '';
});

afterAll(() => server.close());
