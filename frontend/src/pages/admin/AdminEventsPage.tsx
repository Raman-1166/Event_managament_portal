import { Link, useNavigate, useSearchParams } from 'react-router';
import { listEvents } from '../../api/events';
import type { EventStatus } from '../../api/types';
import { AdminEventRow } from '../../components/admin/AdminEventRow';
import { EmptyState } from '../../components/EmptyState';
import { ChoiceChips, SearchForm, SortSelect } from '../../components/EventFilters';
import { Icon } from '../../components/Icon';
import { PageHeading } from '../../components/PageHeading';
import { Pager } from '../../components/Pager';
import { Alert } from '../../components/ui/Alert';
import { Button, ButtonLink } from '../../components/ui/Button';
import {
  adminEventsHref,
  emptyAdminQuery,
  parseAdminEventQuery,
  toAdminListParams,
  type AdminEventQuery,
} from '../../lib/adminEventQuery';
import { useNow } from '../../lib/clock';
import { pluralize } from '../../lib/format';
import { useFlashNotice } from '../../lib/useFlashNotice';
import { usePageTitle } from '../../lib/usePageTitle';
import { useQuery } from '../../lib/useQuery';

const STATUS_OPTIONS: { value: EventStatus | ''; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'DRAFT', label: 'Drafts' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'COMPLETED', label: 'Completed' },
];

const linkClass =
  'inline-flex min-h-6 items-center text-sm font-semibold text-accent-ink underline underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

/** Every event, any status and date (drafts and past events included), with search and a status filter. */
export function AdminEventsPage() {
  usePageTitle('Manage events');
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const now = useNow();
  const [notice] = useFlashNotice();
  const query = parseAdminEventQuery(searchParams);
  const listHref = adminEventsHref(query);

  const { data, error, isLoading, reload } = useQuery(
    `admin-events:${listHref}`,
    (signal) => listEvents('/events/search', toAdminListParams(query), signal),
    { keepPreviousData: true },
  );

  /** Every filter change starts again from page 1. */
  const update = (changes: Partial<AdminEventQuery>) =>
    navigate(adminEventsHref({ ...query, page: 1, ...changes }));
  // Clearing keeps the sort: it is a view preference, not a filter.
  const clearHref = adminEventsHref({ ...emptyAdminQuery(), sort: query.sort });
  const filtered = query.q !== '' || query.status !== '';

  let summary = '';
  if (error) summary = '';
  else if (!data) summary = 'Loading events…';
  else if (data.items.length > 0 && data.totalPages > 1) {
    const first = (data.page - 1) * data.pageSize + 1;
    summary = `Showing ${first}–${first + data.items.length - 1} of ${data.total} events`;
  } else if (data.items.length > 0) summary = pluralize(data.total, 'event');

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-[0.2em] text-accent-ink uppercase">Admin</p>
          <PageHeading className="mt-2">Manage events</PageHeading>
          <p className="mt-3 max-w-xl text-muted">
            Create events, publish them when they’re ready, and keep capacity in step with demand.
          </p>
        </div>
        <ButtonLink to="/admin/events/new" className="self-start sm:self-auto">
          <Icon name="plus" className="size-5" />
          New event
        </ButtonLink>
      </header>

      {notice ? (
        <Alert tone="success" className="mt-6">
          {notice}
        </Alert>
      ) : null}

      <div className="mt-8 space-y-4">
        <SearchForm value={query.q} onSearch={(q) => update({ q })} />
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <ChoiceChips
            legend="Status"
            options={STATUS_OPTIONS}
            value={query.status}
            onChange={(status) => update({ status })}
          />
          <SortSelect value={query.sort} onChange={(sort) => update({ sort })} />
        </div>
      </div>

      <div aria-busy={isLoading} className="mt-8">
        <div className="mb-4 flex min-h-6 flex-wrap items-center gap-x-4 gap-y-1">
          <p role="status" className="text-sm text-muted">
            {summary}
          </p>
          {filtered && data && data.items.length > 0 ? (
            <Link to={clearHref} className={linkClass}>
              Clear filters
            </Link>
          ) : null}
        </div>

        {error ? (
          <Alert
            tone="error"
            title="We couldn’t load events"
            action={
              <Button variant="secondary" size="sm" onClick={reload}>
                <Icon name="refresh" className="size-4" />
                Try again
              </Button>
            }
          >
            {error.message}
          </Alert>
        ) : !data ? (
          <ul className="space-y-3" aria-hidden="true">
            {Array.from({ length: 4 }, (_, i) => (
              <li
                key={i}
                className="h-32 animate-pulse rounded-card border border-line bg-sunken"
              />
            ))}
          </ul>
        ) : data.items.length === 0 ? (
          data.total > 0 ? (
            <EmptyState
              icon="calendar"
              title="This page is empty"
              action={
                <ButtonLink to={adminEventsHref({ ...query, page: 1 })}>
                  Go to the first page
                </ButtonLink>
              }
            >
              There are fewer results than this page number.
            </EmptyState>
          ) : filtered ? (
            <EmptyState
              icon="search"
              title="No events match"
              action={<Button onClick={() => navigate(clearHref)}>Clear filters</Button>}
            >
              Try another name, or show every status.
            </EmptyState>
          ) : (
            <EmptyState
              icon="calendar"
              title="No events yet"
              action={<ButtonLink to="/admin/events/new">Create the first event</ButtonLink>}
            >
              Events you create appear here, drafts included.
            </EmptyState>
          )
        ) : (
          <>
            <ul className={`space-y-3 transition-opacity ${isLoading ? 'opacity-60' : ''}`}>
              {data.items.map((event) => (
                <li key={event.id}>
                  <AdminEventRow event={event} now={now} />
                </li>
              ))}
            </ul>
            <div className="mt-10">
              <Pager
                page={data.page}
                totalPages={data.totalPages}
                hrefFor={(page) => adminEventsHref({ ...query, page })}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
