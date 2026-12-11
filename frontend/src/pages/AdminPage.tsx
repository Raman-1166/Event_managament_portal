import { useCallback, useEffect, useState } from 'react';
import { Edit2, Plus, PlusCircle, Trash2 } from 'lucide-react';
import { getApiErrorMessage } from '../api/client';
import { eventsApi } from '../api/eventsApi';
import { AddSeatsModal } from '../components/AddSeatsModal';
import { AdminEventFormModal } from '../components/AdminEventFormModal';
import { CategoryBadge } from '../components/CategoryBadge';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useToast } from '../context/useToast';
import type { CreateEventPayload, EventItem } from '../types/api';
import { formatCurrency, formatDateTime } from '../utils/format';

export function AdminPage() {
  const { showToast } = useToast();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [seatsTarget, setSeatsTarget] = useState<EventItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EventItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAllEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await eventsApi.search({});
      setEvents(data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load events'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAllEvents();
  }, [loadAllEvents]);

  const handleSaveEvent = async (payload: CreateEventPayload, eventId?: string) => {
    if (eventId) {
      await eventsApi.update(eventId, payload);
      showToast('Event updated successfully.', 'success');
    } else {
      await eventsApi.create(payload);
      showToast('Event created successfully.', 'success');
    }
    setFormOpen(false);
    setEditingEvent(null);
    await loadAllEvents();
  };

  const handleAddSeats = async (eventId: string, seats: number) => {
    await eventsApi.addSeats(eventId, seats);
    showToast(`Added ${seats} seats.`, 'success');
    setSeatsTarget(null);
    await loadAllEvents();
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await eventsApi.remove(deleteTarget.id);
      showToast(`Deleted "${deleteTarget.name}".`, 'success');
      setDeleteTarget(null);
      await loadAllEvents();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Unable to delete event'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white">Admin Event Manager</h1>
          <p className="mt-1 text-sm text-slate-400">
            Create events, update pricing or schedules, replenish seats, and remove unused events.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingEvent(null);
            setFormOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-400"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Event
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-6 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div aria-label="Loading admin events" className="space-y-3">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-20 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60"
            />
          ))}
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-12 text-center text-slate-400">
          No events exist yet. Click &ldquo;New Event&rdquo; to create your first event.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80 shadow-xl">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-800 text-left text-sm">
              <thead className="bg-slate-950/60 text-xs uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3.5">Event</th>
                  <th className="px-4 py-3.5">Category</th>
                  <th className="px-4 py-3.5">Date & Venue</th>
                  <th className="px-4 py-3.5">Price</th>
                  <th className="px-4 py-3.5">Seats Left</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {events.map((event) => (
                  <tr key={event.id} className="transition hover:bg-slate-800/30">
                    <td className="px-4 py-4">
                      <p className="font-semibold text-white">{event.name}</p>
                      <p className="font-mono text-xs text-slate-400">{event.code}</p>
                    </td>
                    <td className="px-4 py-4">
                      <CategoryBadge category={event.category} />
                    </td>
                    <td className="px-4 py-4 text-slate-300">
                      <p>{formatDateTime(event.dateTime)}</p>
                      <p className="text-xs text-slate-400">{event.venue}</p>
                    </td>
                    <td className="px-4 py-4 font-medium text-white">
                      {formatCurrency(event.ticketPrice)}
                    </td>
                    <td className="px-4 py-4 font-semibold text-slate-200">
                      {event.seatsAvailable}
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setSeatsTarget(event)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          Add Seats
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEvent(event);
                            setFormOpen(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                        >
                          <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(event)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <AdminEventFormModal
        open={formOpen}
        editingEvent={editingEvent}
        onClose={() => {
          setFormOpen(false);
          setEditingEvent(null);
        }}
        onSubmit={handleSaveEvent}
      />

      <AddSeatsModal
        event={seatsTarget}
        onClose={() => setSeatsTarget(null)}
        onConfirm={handleAddSeats}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete event?"
        description={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.name}" (${deleteTarget.code})? Events with existing bookings cannot be deleted.`
            : ''
        }
        confirmLabel="Delete event"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />
    </main>
  );
}
