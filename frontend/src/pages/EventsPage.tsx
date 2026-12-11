import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarX2 } from 'lucide-react';
import { getApiErrorMessage } from '../api/client';
import { eventsApi } from '../api/eventsApi';
import { BookingModal } from '../components/BookingModal';
import { EventCard } from '../components/EventCard';
import { SearchFilterBar } from '../components/SearchFilterBar';
import { useToast } from '../context/useToast';
import type { EventItem, EventSearchParams } from '../types/api';
import { EMPTY_FILTERS, type SearchFilterValues } from '../types/filters';
import { dollarsToCents } from '../utils/format';

function buildSearchParams(filters: SearchFilterValues): EventSearchParams {
  const params: EventSearchParams = {};
  if (filters.name.trim()) params.name = filters.name.trim();
  if (filters.venue.trim()) params.venue = filters.venue.trim();
  if (filters.category) params.category = filters.category;
  if (filters.dateFrom) params.dateFrom = `${filters.dateFrom}T00:00:00.000Z`;
  if (filters.dateTo) params.dateTo = `${filters.dateTo}T23:59:59.999Z`;

  if (filters.minPrice.trim()) {
    const cents = dollarsToCents(filters.minPrice);
    if (!Number.isNaN(cents) && cents >= 0) params.minPrice = cents;
  }
  if (filters.maxPrice.trim()) {
    const cents = dollarsToCents(filters.maxPrice);
    if (!Number.isNaN(cents) && cents >= 0) params.maxPrice = cents;
  }
  return params;
}

export function EventsPage() {
  const { showToast } = useToast();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [filters, setFilters] = useState<SearchFilterValues>(EMPTY_FILTERS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<EventItem | null>(null);
  const isInitialMount = useRef(true);

  const fetchEvents = useCallback(async (activeFilters: SearchFilterValues) => {
    setLoading(true);
    setError(null);
    try {
      const hasFilters = Object.values(activeFilters).some((v) => v !== '');
      const data = hasFilters
        ? await eventsApi.search(buildSearchParams(activeFilters))
        : await eventsApi.listUpcoming();
      setEvents(data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load events'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      void fetchEvents(filters);
      return;
    }

    const timer = setTimeout(() => {
      void fetchEvents(filters);
    }, 300);

    return () => clearTimeout(timer);
  }, [filters, fetchEvents]);

  const handleConfirmBooking = async (eventId: string, tickets: number) => {
    await eventsApi.book(eventId, tickets);
    showToast(
      `Confirmed ${tickets} ${tickets === 1 ? 'ticket' : 'tickets'}! View in My Bookings.`,
      'success',
    );
    setSelectedEvent(null);
    await fetchEvents(filters);
  };

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6">
        <h1 className="text-3xl font-bold tracking-tight text-white">Upcoming Events</h1>
        <p className="mt-1 text-sm text-slate-400">
          Browse live events, filter by category or budget, and reserve your seats instantly.
        </p>
      </div>

      <SearchFilterBar
        values={filters}
        onChange={setFilters}
        onReset={() => setFilters(EMPTY_FILTERS)}
      />

      {error && (
        <div
          role="alert"
          className="mt-6 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div
          aria-label="Loading events"
          className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className="h-64 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
            >
              <div className="h-5 w-20 rounded-full bg-slate-800" />
              <div className="mt-4 h-6 w-3/4 rounded bg-slate-800" />
              <div className="mt-4 space-y-2">
                <div className="h-4 w-1/2 rounded bg-slate-800" />
                <div className="h-4 w-2/3 rounded bg-slate-800" />
                <div className="h-4 w-1/3 rounded bg-slate-800" />
              </div>
            </div>
          ))}
        </div>
      ) : events.length === 0 ? (
        <div className="mt-10 flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 px-6 py-14 text-center">
          <CalendarX2 className="h-12 w-12 text-slate-500" aria-hidden="true" />
          <h2 className="mt-3 text-lg font-semibold text-white">No matching events found</h2>
          <p className="mt-1 max-w-md text-sm text-slate-400">
            Try adjusting your search keywords, date range, or price filters to discover more
            events.
          </p>
          {Object.values(filters).some((v) => v !== '') && (
            <button
              type="button"
              onClick={() => setFilters(EMPTY_FILTERS)}
              className="mt-5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500"
            >
              Clear all filters
            </button>
          )}
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {events.map((event) => (
            <EventCard key={event.id} event={event} onBook={setSelectedEvent} />
          ))}
        </div>
      )}

      <BookingModal
        event={selectedEvent}
        onClose={() => setSelectedEvent(null)}
        onConfirm={handleConfirmBooking}
      />
    </main>
  );
}
