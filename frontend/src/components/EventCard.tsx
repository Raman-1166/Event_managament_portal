import { Calendar, MapPin, Ticket, Users } from 'lucide-react';
import type { EventItem } from '../types/api';
import { formatCurrency, formatDateTime, isEventStarted } from '../utils/format';
import { CategoryBadge } from './CategoryBadge';

interface EventCardProps {
  event: EventItem;
  onBook: (event: EventItem) => void;
  now?: Date;
}

export function EventCard({ event, onBook, now }: EventCardProps) {
  const started = isEventStarted(event.dateTime, now);
  const soldOut = event.seatsAvailable <= 0;
  const isDisabled = started || soldOut;
  const disabledReason = started ? 'Started' : soldOut ? 'Sold out' : null;

  return (
    <article className="group flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-lg transition hover:border-slate-700 hover:bg-slate-900">
      <div>
        <div className="flex items-start justify-between gap-2">
          <CategoryBadge category={event.category} />
          <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-400">
            {event.code}
          </span>
        </div>

        <h2 className="mt-3 text-lg font-semibold text-white group-hover:text-indigo-300 transition">
          {event.name}
        </h2>

        <dl className="mt-4 space-y-2 text-sm text-slate-300">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <dd className="truncate">{event.venue}</dd>
          </div>
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <dd>{formatDateTime(event.dateTime)}</dd>
          </div>
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <dd>
              <span
                className={
                  soldOut
                    ? 'font-medium text-rose-400'
                    : event.seatsAvailable <= 10
                      ? 'font-medium text-amber-300'
                      : 'text-slate-300'
                }
              >
                {event.seatsAvailable} {event.seatsAvailable === 1 ? 'seat' : 'seats'} left
              </span>
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-5 flex items-center justify-between border-t border-slate-800 pt-4">
        <div>
          <p className="text-xs uppercase tracking-wider text-slate-400">Price</p>
          <p className="text-xl font-bold text-white">{formatCurrency(event.ticketPrice)}</p>
        </div>

        <div className="flex flex-col items-end gap-1">
          <button
            type="button"
            disabled={isDisabled}
            onClick={() => onBook(event)}
            aria-label={
              disabledReason ? `Book ${event.name} (${disabledReason})` : `Book ${event.name}`
            }
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-400"
          >
            <Ticket className="h-4 w-4" aria-hidden="true" />
            {disabledReason ?? 'Book'}
          </button>
          {disabledReason && (
            <span className="text-xs font-medium text-rose-400" data-testid="book-disabled-reason">
              {disabledReason}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
