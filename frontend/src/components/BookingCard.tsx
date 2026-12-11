import { Calendar, MapPin, Ticket, XCircle } from 'lucide-react';
import type { BookingWithEvent } from '../types/api';
import { formatCurrency, formatDateTime, isEventStarted } from '../utils/format';
import { CategoryBadge } from './CategoryBadge';

interface BookingCardProps {
  booking: BookingWithEvent;
  onRequestCancel: (booking: BookingWithEvent) => void;
  now?: Date;
}

export function BookingCard({ booking, onRequestCancel, now }: BookingCardProps) {
  const isConfirmed = booking.status === 'CONFIRMED';
  const eventStarted = isEventStarted(booking.event.dateTime, now);
  const canCancel = isConfirmed && !eventStarted;

  return (
    <article className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-md sm:flex-row sm:items-center">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
              isConfirmed
                ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/15 text-rose-300'
            }`}
          >
            {booking.status}
          </span>
          <CategoryBadge category={booking.event.category} />
          <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-400">
            {booking.event.code}
          </span>
        </div>

        <h2 className="text-lg font-semibold text-white">{booking.event.name}</h2>

        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-4 w-4 text-slate-400" aria-hidden="true" />
            {booking.event.venue}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="h-4 w-4 text-slate-400" aria-hidden="true" />
            {formatDateTime(booking.event.dateTime)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Ticket className="h-4 w-4 text-slate-400" aria-hidden="true" />
            {booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'}
          </span>
        </div>

        <p className="text-xs text-slate-400">
          Booked on {formatDateTime(booking.bookedAt)}
          {booking.cancelledAt ? ` · Cancelled on ${formatDateTime(booking.cancelledAt)}` : ''}
        </p>
      </div>

      <div className="flex items-center justify-between gap-4 border-t border-slate-800 pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
        <div className="text-left sm:text-right">
          <p className="text-xs uppercase tracking-wider text-slate-400">Total paid</p>
          <p className="text-xl font-bold text-white">{formatCurrency(booking.totalPrice)}</p>
        </div>

        {canCancel && (
          <button
            type="button"
            onClick={() => onRequestCancel(booking)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-sm font-semibold text-rose-200 transition hover:bg-rose-500/20 focus:outline-none focus:ring-2 focus:ring-rose-400"
          >
            <XCircle className="h-4 w-4" aria-hidden="true" />
            Cancel
          </button>
        )}
      </div>
    </article>
  );
}
