import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { getApiErrorMessage } from '../api/client';
import {
  EVENT_CATEGORIES,
  type CreateEventPayload,
  type EventCategory,
  type EventItem,
} from '../types/api';
import { centsToDollarsString, dollarsToCents, toDateTimeLocalInput } from '../utils/format';

interface AdminEventFormModalProps {
  open: boolean;
  editingEvent: EventItem | null;
  onClose: () => void;
  onSubmit: (payload: CreateEventPayload, eventId?: string) => Promise<void>;
}

export function AdminEventFormModal({
  open,
  editingEvent,
  onClose,
  onSubmit,
}: AdminEventFormModalProps) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [venue, setVenue] = useState('');
  const [category, setCategory] = useState<EventCategory>('concert');
  const [dateTime, setDateTime] = useState('');
  const [priceDollars, setPriceDollars] = useState('');
  const [seatsAvailable, setSeatsAvailable] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingEvent) {
      setCode(editingEvent.code);
      setName(editingEvent.name);
      setVenue(editingEvent.venue);
      setCategory(editingEvent.category);
      setDateTime(toDateTimeLocalInput(editingEvent.dateTime));
      setPriceDollars(centsToDollarsString(editingEvent.ticketPrice));
      setSeatsAvailable(String(editingEvent.seatsAvailable));
    } else {
      setCode('');
      setName('');
      setVenue('');
      setCategory('concert');
      setDateTime('');
      setPriceDollars('');
      setSeatsAvailable('100');
    }
  }, [open, editingEvent]);

  if (!open) {
    return null;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const cents = dollarsToCents(priceDollars);
    const seats = Number(seatsAvailable);

    if (!code.trim() || !name.trim() || !venue.trim() || !dateTime) {
      setError('All fields are required');
      return;
    }
    if (Number.isNaN(cents) || cents < 0) {
      setError('Ticket price must be a non-negative amount');
      return;
    }
    if (!Number.isInteger(seats) || seats < 0) {
      setError('Seats available must be a non-negative whole number');
      return;
    }

    const isoDate = new Date(dateTime).toISOString();

    setSubmitting(true);
    try {
      await onSubmit(
        {
          code: code.trim(),
          name: name.trim(),
          venue: venue.trim(),
          category,
          dateTime: isoDate,
          ticketPrice: cents,
          seatsAvailable: seats,
        },
        editingEvent?.id,
      );
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to save event'));
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-event-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 id="admin-event-modal-title" className="text-xl font-bold text-white">
            {editingEvent ? 'Edit Event' : 'Create New Event'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close event form"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="event-code" className="mb-1 block text-xs font-medium text-slate-300">
                Event code
              </label>
              <input
                id="event-code"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="EVT-ROCK-01"
                className={inputClass}
              />
            </div>

            <div>
              <label
                htmlFor="event-category"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Category
              </label>
              <select
                id="event-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as EventCategory)}
                className={inputClass}
              >
                {EVENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat.charAt(0).toUpperCase() + cat.slice(1)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="event-name" className="mb-1 block text-xs font-medium text-slate-300">
              Event name
            </label>
            <input
              id="event-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Symphony Under the Stars"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="event-venue" className="mb-1 block text-xs font-medium text-slate-300">
              Venue
            </label>
            <input
              id="event-venue"
              type="text"
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              placeholder="Grand Civic Hall"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="event-date" className="mb-1 block text-xs font-medium text-slate-300">
              Date & Time
            </label>
            <input
              id="event-date"
              type="datetime-local"
              value={dateTime}
              onChange={(e) => setDateTime(e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="event-price"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Ticket Price ($)
              </label>
              <input
                id="event-price"
                type="number"
                min="0"
                step="0.01"
                value={priceDollars}
                onChange={(e) => setPriceDollars(e.target.value)}
                placeholder="49.99"
                className={inputClass}
              />
            </div>
            <div>
              <label
                htmlFor="event-seats"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Seats Available
              </label>
              <input
                id="event-seats"
                type="number"
                min="0"
                step="1"
                value={seatsAvailable}
                onChange={(e) => setSeatsAvailable(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : editingEvent ? 'Save Changes' : 'Create Event'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
