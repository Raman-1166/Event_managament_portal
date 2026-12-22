import type { EventDto } from '../api/types';
import { grouped, MAX_CAPACITY } from './eventLimits';
import { pluralize } from './format';

/** Can the admin do this now? If not, the reason is shown instead of a button that would fail. */
export type Gate = { allowed: true } | { allowed: false; reason: string };
export type SeatsGate = { allowed: true; max: number } | { allowed: false; reason: string };

/** null = the action does not apply to the event's status at all (nothing is shown). */
export interface AdminActions {
  publish: Gate | null;
  unpublish: Gate | null;
  complete: Gate | null;
  addSeats: SeatsGate | null;
  remove: Gate | null;
}

/** Seats held by confirmed bookings (the backend's invariant: totalSeats - seatsAvailable). */
export const seatsBooked = (event: EventDto) => event.totalSeats - event.seatsAvailable;

const hasStarted = (event: EventDto, now: Date) =>
  new Date(event.dateTime).getTime() <= now.getTime();

/** A published event that has started: the admin should mark it as completed. */
export const needsCompletion = (event: EventDto, now: Date) =>
  event.status === 'PUBLISHED' && hasStarted(event, now);

/**
 * Mirrors the backend's rules (eventRules.assertStatusTransition, add-seats cap, delete guard) for the
 * UI only: the server re-checks everything and its answer wins (e.g. cancelled bookings, which only
 * it can see, still block a delete).
 */
export function adminActions(event: EventDto, now: Date): AdminActions {
  if (event.status === 'COMPLETED') {
    return { publish: null, unpublish: null, complete: null, addSeats: null, remove: null };
  }
  const started = hasStarted(event, now);
  const booked = seatsBooked(event);
  const room = MAX_CAPACITY - event.totalSeats;

  const addSeats: SeatsGate = started
    ? { allowed: false, reason: 'Seats can’t be added after the event has started.' }
    : room <= 0
      ? {
          allowed: false,
          reason: `It’s already at the maximum capacity of ${grouped(MAX_CAPACITY)} seats.`,
        }
      : { allowed: true, max: room };
  const remove: Gate =
    booked > 0
      ? { allowed: false, reason: 'Events with booked seats can’t be deleted.' }
      : { allowed: true };

  if (event.status === 'DRAFT') {
    return {
      publish: started
        ? {
            allowed: false,
            reason:
              'It can’t be published because its start time has passed. Change the date first.',
          }
        : { allowed: true },
      unpublish: null,
      complete: null,
      addSeats,
      remove,
    };
  }

  return {
    publish: null,
    unpublish:
      booked > 0
        ? {
            allowed: false,
            reason: `It can’t go back to draft while ${pluralize(booked, 'seat')} ${booked === 1 ? 'is' : 'are'} booked.`,
          }
        : { allowed: true },
    complete: started
      ? { allowed: true }
      : { allowed: false, reason: 'You can mark it as completed once the event has started.' },
    addSeats,
    remove,
  };
}
