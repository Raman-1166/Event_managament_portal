import { useEffect, useState } from 'react';
import { Minus, Plus, Ticket, X } from 'lucide-react';
import { getApiErrorMessage } from '../api/client';
import type { EventItem } from '../types/api';
import { formatCurrency, formatDateTime } from '../utils/format';

interface BookingModalProps {
  event: EventItem | null;
  onClose: () => void;
  onConfirm: (eventId: string, tickets: number) => Promise<void>;
}

export function BookingModal({ event, onClose, onConfirm }: BookingModalProps) {
  const [rawCount, setRawCount] = useState('1');
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    setRawCount('1');
    setApiError(null);
    setSubmitting(false);
  }, [event]);

  useEffect(() => {
    if (!event) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [event, submitting, onClose]);

  if (!event) {
    return null;
  }

  const parsed = Number(rawCount);
  const isInteger = rawCount.trim() !== '' && Number.isInteger(parsed);
  let validationError: string | null = null;
  if (!isInteger || parsed < 1) {
    validationError = 'Enter a whole number of at least 1 ticket';
  } else if (parsed > event.seatsAvailable) {
    validationError = `Only ${event.seatsAvailable} ${event.seatsAvailable === 1 ? 'seat' : 'seats'} available`;
  }

  const validTickets = validationError === null ? parsed : 0;
  const totalPrice = validTickets * event.ticketPrice;

  const handleDecrement = () => {
    const current = isInteger ? parsed : 1;
    const next = Math.max(1, current - 1);
    setRawCount(String(next));
    setApiError(null);
  };

  const handleIncrement = () => {
    const current = isInteger ? parsed : 0;
    const next = Math.min(event.seatsAvailable, current + 1);
    setRawCount(String(next));
    setApiError(null);
  };

  const handleConfirm = async () => {
    if (validationError !== null) {
      return;
    }
    setSubmitting(true);
    setApiError(null);
    try {
      await onConfirm(event.id, parsed);
    } catch (err) {
      setApiError(getApiErrorMessage(err, 'Unable to complete booking'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
              Confirm Reservation
            </p>
            <h2 id="booking-modal-title" className="mt-1 text-xl font-bold text-white">
              {event.name}
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              {event.venue} · {formatDateTime(event.dateTime)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close booking modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white focus:outline-none focus:ring-2 focus:ring-indigo-400"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-400">Price per ticket</span>
            <span className="font-semibold text-white">{formatCurrency(event.ticketPrice)}</span>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-sm">
            <span className="text-slate-400">Seats remaining</span>
            <span className="font-semibold text-emerald-400">{event.seatsAvailable}</span>
          </div>
        </div>

        <div className="mt-5">
          <label
            htmlFor="booking-ticket-count"
            className="mb-2 block text-sm font-medium text-slate-300"
          >
            Number of tickets
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleDecrement}
              disabled={submitting || (isInteger && parsed <= 1)}
              aria-label="Decrease ticket count"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-white transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <input
              id="booking-ticket-count"
              type="number"
              min={1}
              max={event.seatsAvailable}
              step={1}
              value={rawCount}
              onChange={(e) => {
                setRawCount(e.target.value);
                setApiError(null);
              }}
              className="h-10 w-24 rounded-xl border border-slate-700 bg-slate-950 text-center text-base font-semibold text-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
            <button
              type="button"
              onClick={handleIncrement}
              disabled={submitting || (isInteger && parsed >= event.seatsAvailable)}
              aria-label="Increase ticket count"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-white transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {validationError && (
            <p role="alert" className="mt-2 text-sm text-rose-400">
              {validationError}
            </p>
          )}
        </div>

        {apiError && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200"
          >
            {apiError}
          </div>
        )}

        <div className="mt-5 flex items-center justify-between border-t border-slate-800 pt-4">
          <span className="text-sm font-medium text-slate-300">Total price</span>
          <span data-testid="booking-total-price" className="text-2xl font-bold text-white">
            {formatCurrency(totalPrice)}
          </span>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-400"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting || validationError !== null}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Ticket className="h-4 w-4" aria-hidden="true" />
            {submitting ? 'Booking...' : 'Confirm Booking'}
          </button>
        </div>
      </div>
    </div>
  );
}
