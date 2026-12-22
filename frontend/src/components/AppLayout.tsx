import { useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/useAuth';
import { config } from '../config';
import { timeZoneLabel } from '../lib/format';
import { BrandMark } from './BrandMark';
import { Icon } from './Icon';
import { ThemeToggle } from './ThemeToggle';

// Phones: two equal tabs; with the admin's third tab they size to their labels (fits 320px).
const navLinkClass =
  (width: string) =>
  ({ isActive }: { isActive: boolean }) =>
    [
      `relative inline-flex min-h-11 ${width} items-center justify-center rounded-control px-3 text-[0.95rem] font-medium whitespace-nowrap transition-colors sm:flex-none`,
      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
      isActive
        ? 'text-ink after:absolute after:inset-x-3 after:bottom-1.5 after:h-0.5 after:rounded-full after:bg-accent'
        : 'text-muted hover:text-ink',
    ].join(' ');

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

/** Moves focus to the new page's h1 after client-side navigation, as a full page load would. */
function useFocusOnNavigation() {
  const { pathname } = useLocation();
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current === pathname) return; // first render (and StrictMode's re-run)
    previous.current = pathname;
    const target = document.getElementById('page-heading') ?? document.getElementById('main');
    target?.focus({ preventScroll: true });
  }, [pathname]);
}

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const isAdmin = user?.role === 'ADMIN';
  const tabClass = navLinkClass(isAdmin ? 'flex-auto' : 'flex-1');
  useFocusOnNavigation();

  function handleLogout() {
    logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-control bg-ink px-4 py-3 font-semibold text-canvas focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-md">
        {/* Phones: brand + actions on the first row, the nav tabs on a second row (fits 320px). */}
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2 sm:flex-nowrap sm:gap-4 sm:px-6 sm:py-2.5">
          <Link
            to="/"
            className="mr-1 flex items-center gap-2.5 rounded-control py-1 pr-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <BrandMark className="size-9" />
            <span className="font-display text-[1.35rem] font-semibold tracking-tight text-ink">
              {config.appName}
            </span>
          </Link>

          {user ? (
            <nav
              aria-label="Main"
              className="order-last flex w-full items-center gap-0.5 border-t border-line pt-1 sm:order-none sm:w-auto sm:border-0 sm:pt-0"
            >
              <NavLink to="/" end className={tabClass}>
                Events
              </NavLink>
              <NavLink to="/bookings" className={tabClass}>
                My bookings
              </NavLink>
              {isAdmin ? (
                <NavLink to="/admin" className={tabClass}>
                  Admin
                </NavLink>
              ) : null}
            </nav>
          ) : null}

          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <ThemeToggle />
            {user ? (
              <>
                <div className="hidden items-center gap-2.5 pl-1 md:flex">
                  <span
                    aria-hidden="true"
                    className="inline-flex size-9 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent-ink"
                  >
                    {initials(user.name)}
                  </span>
                  <span className="max-w-40 truncate text-sm font-medium text-ink">
                    <span className="sr-only">Signed in as </span>
                    {user.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-control px-3 text-sm font-medium text-muted transition-colors hover:bg-sunken hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <Icon name="logOut" className="size-[1.1rem]" />
                  {/* Icon-only on phones; the text stays the accessible name. */}
                  <span className="max-sm:sr-only">Log out</span>
                </button>
              </>
            ) : null}
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        <Outlet />
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-6 text-sm text-muted sm:px-6">
          <p>
            <span className="font-display font-semibold text-ink">{config.appName}</span> · Event
            tickets, without the queue.
          </p>
          <p>Prices in Indian rupees (₹) · Event times in {timeZoneLabel()}</p>
        </div>
      </footer>
      <ScrollRestoration />
    </div>
  );
}
