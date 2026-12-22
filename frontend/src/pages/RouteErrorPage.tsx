import { buttonClasses } from '../components/ui/buttonStyles';
import { usePageTitle } from '../lib/usePageTitle';

/** Last-resort screen when rendering throws (it replaces the whole layout, so it stands alone). */
export function RouteErrorPage() {
  usePageTitle('Something went wrong');
  return (
    <main
      id="main"
      className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center px-4 text-center"
    >
      <h1 className="font-display text-4xl font-semibold text-ink">Something went wrong</h1>
      <p className="mt-3 text-muted">
        An unexpected error stopped this page from loading. Reloading usually fixes it.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          className={buttonClasses('primary')}
          onClick={() => window.location.reload()}
        >
          Reload page
        </button>
        <a href="/" className={buttonClasses('secondary')}>
          Go to events
        </a>
      </div>
    </main>
  );
}
