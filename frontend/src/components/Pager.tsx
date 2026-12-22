import { Link } from 'react-router';
import { Icon } from './Icon';

const linkClass =
  'inline-flex min-h-11 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';
// Inactive: dashed outline + muted text instead of opacity, so the label still meets 4.5:1
// (opacity-50 measured 2.12:1 light / 2.91:1 dark in Chromium + axe).
const disabledClass =
  'inline-flex min-h-11 cursor-default items-center gap-1.5 rounded-control border border-dashed border-line-strong px-4 text-sm font-semibold text-muted select-none';

/** Real links (shareable, open-in-new-tab, crawlable); the unavailable direction is inert text. */
export function Pager({
  page,
  totalPages,
  hrefFor,
}: {
  page: number;
  totalPages: number;
  hrefFor: (page: number) => string;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3">
      {page > 1 ? (
        <Link to={hrefFor(page - 1)} aria-label="Previous page" className={linkClass}>
          <Icon name="chevronLeft" className="size-4" />
          Previous
        </Link>
      ) : (
        <span aria-hidden="true" className={disabledClass}>
          <Icon name="chevronLeft" className="size-4" />
          Previous
        </span>
      )}
      <p className="text-sm text-muted">
        Page {page} of {totalPages}
      </p>
      {page < totalPages ? (
        <Link to={hrefFor(page + 1)} aria-label="Next page" className={linkClass}>
          Next
          <Icon name="chevronRight" className="size-4" />
        </Link>
      ) : (
        <span aria-hidden="true" className={disabledClass}>
          Next
          <Icon name="chevronRight" className="size-4" />
        </span>
      )}
    </nav>
  );
}
