import { useId, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { listEvents } from '../api/events';
import { BulbStrip } from '../components/BrandMark';
import { EmptyState } from '../components/EmptyState';
import { EventCard, EventCardSkeleton } from '../components/EventCard';
import { CategoryChips, FiltersPanel, SearchForm, SortSelect } from '../components/EventFilters';
import { Icon } from '../components/Icon';
import { PageHeading } from '../components/PageHeading';
import { Pager } from '../components/Pager';
import { Alert } from '../components/ui/Alert';
import { Button, ButtonLink } from '../components/ui/Button';
import { config } from '../config';
import { useClock } from '../lib/clock';
import {
  activeFilterCount,
  emptyQuery,
  hasSearchFilters,
  parseEventQuery,
  toApiRequest,
  toSearchParams,
  type EventQuery,
} from '../lib/eventQuery';
import { pluralize } from '../lib/format';
import { usePageTitle } from '../lib/usePageTitle';
import { useQuery } from '../lib/useQuery';

const hrefOf = (query: EventQuery) => {
  const search = toSearchParams(query).toString();
  return search ? `/?${search}` : '/';
};

export function EventsPage() {
  usePageTitle('What’s on');
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const clock = useClock();
  const filtersId = useId();
  const query = parseEventQuery(searchParams);
  const listHref = hrefOf(query);
  const filterCount = activeFilterCount(query);
  const [filtersOpen, setFiltersOpen] = useState(filterCount > 0);

  const { data, error, isLoading, reload } = useQuery(
    `events:${listHref}`,
    (signal) => {
      // "now" is read when the request is made, so the URL (and the cache key) stay stable.
      const { endpoint, params } = toApiRequest(query, {
        now: clock.now(),
        timeZone: config.eventTimeZone,
        pageSize: config.pageSize,
      });
      return listEvents(endpoint, params, signal);
    },
    { keepPreviousData: true },
  );

  /** Every filter change starts again from page 1. */
  const update = (changes: Partial<EventQuery>) =>
    navigate(hrefOf({ ...query, page: 1, ...changes }));
  // Clearing keeps the sort: it is a view preference, not a filter.
  const clearHref = hrefOf({ ...emptyQuery(), sort: query.sort });
  const clearFilters = () => navigate(clearHref);
  const filtered = hasSearchFilters(query);

  let summary = '';
  if (error) summary = '';
  else if (!data) summary = 'Loading events…';
  else if (data.items.length > 0 && data.totalPages > 1) {
    const first = (data.page - 1) * data.pageSize + 1;
    summary = `Showing ${first}–${first + data.items.length - 1} of ${data.total} events`;
  } else if (data.items.length > 0) summary = pluralize(data.total, 'event');

  return (
    <>
      <section className="relative overflow-hidden border-b border-line bg-surface">
        <BulbStrip className="absolute inset-x-0 top-3" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-32 right-[-10%] size-[28rem] rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--color-accent)_18%,transparent),transparent_65%)]"
        />
        <div className="relative mx-auto max-w-6xl px-4 pt-14 pb-10 sm:px-6">
          <p className="text-xs font-semibold tracking-[0.2em] text-accent-ink uppercase">
            Now booking
          </p>
          <PageHeading className="mt-3">What’s on</PageHeading>
          <p className="mt-3 max-w-xl text-lg text-muted">
            Concerts, conferences, sports and theatre. Find your night out and book up to 10 seats
            in seconds.
          </p>
          <div className="mt-7">
            <SearchForm value={query.q} onSearch={(q) => update({ q })} />
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <CategoryChips value={query.category} onChange={(category) => update({ category })} />
          <div className="flex flex-wrap items-center gap-3">
            <SortSelect value={query.sort} onChange={(sort) => update({ sort })} />
            <Button
              variant="secondary"
              size="sm"
              aria-expanded={filtersOpen}
              aria-controls={filtersId}
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <Icon name="sliders" className="size-4" />
              {`More filters${filterCount > 0 ? ` (${filterCount})` : ''}`}
            </Button>
          </div>
        </div>

        <FiltersPanel
          id={filtersId}
          open={filtersOpen}
          query={query}
          onApply={(draft) => update(draft)}
        />

        <div aria-busy={isLoading} className="mt-8">
          <div className="mb-4 flex min-h-6 flex-wrap items-center gap-x-4 gap-y-1">
            <p role="status" className="text-sm text-muted">
              {summary}
            </p>
            {/* Outside the live region, so it is not announced with every count. The empty state
                has its own "Clear filters" button. */}
            {filtered && data && data.items.length > 0 ? (
              <Link
                to={clearHref}
                className="inline-flex min-h-6 items-center text-sm font-semibold text-accent-ink underline underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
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
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <EventCardSkeleton key={i} />
              ))}
            </div>
          ) : data.items.length === 0 ? (
            data.total > 0 ? (
              <EmptyState
                icon="calendar"
                title="This page is empty"
                action={
                  <ButtonLink to={hrefOf({ ...query, page: 1 })}>Go to the first page</ButtonLink>
                }
              >
                There are fewer results than this page number.
              </EmptyState>
            ) : filtered ? (
              <EmptyState
                icon="search"
                title="No events match your search"
                action={<Button onClick={clearFilters}>Clear filters</Button>}
              >
                Try another name or category, widen the dates or price range, or include past
                events.
              </EmptyState>
            ) : (
              <EmptyState icon="calendar" title="No upcoming events yet">
                New events are added all the time. Check back soon.
              </EmptyState>
            )
          ) : (
            <>
              <ul
                className={`grid gap-6 transition-opacity sm:grid-cols-2 lg:grid-cols-3 ${isLoading ? 'opacity-60' : ''}`}
              >
                {data.items.map((event) => (
                  <li key={event.id}>
                    <EventCard event={event} linkState={{ from: listHref }} />
                  </li>
                ))}
              </ul>
              <div className="mt-10">
                <Pager
                  page={data.page}
                  totalPages={data.totalPages}
                  hrefFor={(page) => hrefOf({ ...query, page })}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
