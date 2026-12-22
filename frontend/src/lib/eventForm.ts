import type { CreateEventInput, UpdateEventInput } from '../api/adminEvents';
import type { ApiError } from '../api/errors';
import type { CreatableEventStatus, EventCategory, EventDto } from '../api/types';
import { seatsBooked } from './eventAdmin';
import {
  grouped,
  MAX_CAPACITY,
  MAX_DESCRIPTION_LENGTH,
  MAX_IMAGE_URL_LENGTH,
  MAX_PRICE_PAISE,
} from './eventLimits';
import { formatMoney, pluralize } from './format';
import { isoToZonedInputs, parseDay, zonedDateTimeToIso } from './zonedTime';

/** What the admin types: text as entered, money in rupees, date + time as venue wall-clock time. */
export interface EventFormValues {
  name: string;
  code: string;
  category: EventCategory | '';
  venue: string;
  /** YYYY-MM-DD at the venue. */
  date: string;
  /** HH:MM (24 h) at the venue. */
  time: string;
  /** Rupees, e.g. "499.50". */
  price: string;
  /** New event: the initial capacity. Editing: totalSeats. */
  capacity: string;
  description: string;
  imageUrl: string;
  /** New events only (status changes have their own endpoint). */
  status: CreatableEventStatus;
}

export type EventFormField = keyof EventFormValues;
export type EventFormErrors = Partial<Record<EventFormField, string>>;

/** On-screen order: the first field with an error gets focus. */
export const EVENT_FORM_FIELDS: readonly EventFormField[] = [
  'name',
  'code',
  'category',
  'venue',
  'date',
  'time',
  'price',
  'capacity',
  'description',
  'imageUrl',
  'status',
];

/** New events start as drafts in the UI, so they can be checked before guests see them. */
export const EMPTY_EVENT_FORM: EventFormValues = {
  name: '',
  code: '',
  category: '',
  venue: '',
  date: '',
  time: '',
  price: '',
  capacity: '',
  description: '',
  imageUrl: '',
  status: 'DRAFT',
};

const RUPEES = /^(\d{1,8})(?:\.(\d{1,2}))?$/;
const WHOLE_NUMBER = /^\d{1,7}$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "499.5" -> 49950. String arithmetic, so "0.29" is 29 (not 28.999…). null if not an amount. */
export function rupeesToPaise(value: string): number | null {
  const match = RUPEES.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

/** 49950 -> "499.50"; 149900 -> "1499". */
export function paiseToRupees(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  return rest === 0 ? String(rupees) : `${rupees}.${String(rest).padStart(2, '0')}`;
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/** The form edits minutes only, so a stored instant with seconds is not a "change". */
const sameMinute = (a: string, b: string) =>
  Math.floor(new Date(a).getTime() / 60_000) === Math.floor(new Date(b).getTime() / 60_000);

interface ValidateOptions {
  now: Date;
  timeZone: string;
  /** Editing: the saved event (capacity floor, and whether the date changed). */
  original?: EventDto;
}

export function validateEventForm(
  values: EventFormValues,
  { now, timeZone, original }: ValidateOptions,
): EventFormErrors {
  const errors: EventFormErrors = {};
  if (!values.name.trim()) errors.name = 'Enter the event name.';
  if (!values.code.trim()) errors.code = 'Enter an event code.';
  if (!values.category) errors.category = 'Choose a category.';
  if (!values.venue.trim()) errors.venue = 'Enter the venue.';

  if (!values.date) errors.date = 'Enter the date.';
  else if (!parseDay(values.date)) errors.date = 'Enter a valid date.';
  if (!values.time) errors.time = 'Enter the start time.';
  else if (!TIME.test(values.time)) errors.time = 'Enter a valid time, like 19:30.';
  const start =
    errors.date || errors.time ? null : zonedDateTimeToIso(values.date, values.time, timeZone);
  if (start) {
    // A new event must be in the future (the backend says so too). When editing, only a changed
    // date is checked, and never for a completed event (correcting history is allowed).
    const mustBeFuture =
      !original || (!sameMinute(start, original.dateTime) && original.status !== 'COMPLETED');
    if (mustBeFuture && new Date(start).getTime() <= now.getTime()) {
      errors.date = 'The start must be in the future.';
    }
  }

  const price = values.price.trim();
  if (!price) {
    errors.price = 'Enter the ticket price (0 for a free event).';
  } else {
    const paise = rupeesToPaise(price);
    if (paise === null) errors.price = 'Enter an amount in rupees, like 499 or 499.50.';
    else if (paise > MAX_PRICE_PAISE)
      errors.price = `The price can be at most ${formatMoney(MAX_PRICE_PAISE)}.`;
  }

  const capacityText = values.capacity.trim();
  if (!capacityText) {
    errors.capacity = 'Enter the number of seats.';
  } else {
    const capacity = WHOLE_NUMBER.test(capacityText) ? Number(capacityText) : Number.NaN;
    const booked = original ? seatsBooked(original) : 0;
    if (!(capacity >= 1 && capacity <= MAX_CAPACITY)) {
      errors.capacity = `Enter a whole number of seats from 1 to ${grouped(MAX_CAPACITY)}.`;
    } else if (capacity < booked) {
      errors.capacity = `Capacity can’t be lower than the ${pluralize(booked, 'seat')} already booked.`;
    }
  }

  const description = values.description.trim();
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    errors.description = `Keep the description to ${grouped(MAX_DESCRIPTION_LENGTH)} characters (it has ${grouped(description.length)}).`;
  }

  const imageUrl = values.imageUrl.trim();
  if (imageUrl.length > MAX_IMAGE_URL_LENGTH) {
    errors.imageUrl = `The image link can be at most ${grouped(MAX_IMAGE_URL_LENGTH)} characters.`;
  } else if (imageUrl && !isHttpsUrl(imageUrl)) {
    errors.imageUrl = 'Use a full https:// link, like https://example.com/poster.jpg.';
  }
  return errors;
}

export function formValuesFromEvent(event: EventDto, timeZone: string): EventFormValues {
  const { date, time } = isoToZonedInputs(event.dateTime, timeZone);
  return {
    name: event.name,
    code: event.code,
    category: event.category,
    venue: event.venue,
    date,
    time,
    price: paiseToRupees(event.ticketPrice),
    capacity: String(event.totalSeats),
    description: event.description ?? '',
    imageUrl: event.imageUrl ?? '',
    status: event.status === 'DRAFT' ? 'DRAFT' : 'PUBLISHED',
  };
}

/** Call after validateEventForm returned no errors. */
export function toCreateInput(values: EventFormValues, timeZone: string): CreateEventInput {
  if (!values.category) throw new Error('toCreateInput: validate the form first');
  return {
    code: values.code.trim(),
    name: values.name.trim(),
    venue: values.venue.trim(),
    category: values.category,
    dateTime: zonedDateTimeToIso(values.date, values.time, timeZone) ?? '',
    ticketPrice: rupeesToPaise(values.price) ?? 0,
    seatsAvailable: Number(values.capacity.trim()),
    description: values.description.trim() || null,
    imageUrl: values.imageUrl.trim() || null,
    status: values.status,
  };
}

/** Only what differs from the saved event ({} = nothing to save; the backend rejects an empty PUT). */
export function toUpdateInput(
  values: EventFormValues,
  original: EventDto,
  timeZone: string,
): UpdateEventInput {
  const next = toCreateInput(values, timeZone);
  const changes: UpdateEventInput = {};
  if (next.code !== original.code) changes.code = next.code;
  if (next.name !== original.name) changes.name = next.name;
  if (next.venue !== original.venue) changes.venue = next.venue;
  if (next.category !== original.category) changes.category = next.category;
  if (!sameMinute(next.dateTime, original.dateTime)) changes.dateTime = next.dateTime;
  if (next.ticketPrice !== original.ticketPrice) changes.ticketPrice = next.ticketPrice;
  if (next.seatsAvailable !== original.totalSeats) changes.totalSeats = next.seatsAvailable;
  if (next.description !== (original.description ?? null)) changes.description = next.description;
  if (next.imageUrl !== (original.imageUrl ?? null)) changes.imageUrl = next.imageUrl;
  return changes;
}

const SERVER_FIELDS: Readonly<Record<string, EventFormField>> = {
  name: 'name',
  code: 'code',
  venue: 'venue',
  category: 'category',
  dateTime: 'date',
  ticketPrice: 'price',
  seatsAvailable: 'capacity',
  totalSeats: 'capacity',
  description: 'description',
  imageUrl: 'imageUrl',
  status: 'status',
};

/**
 * Server errors that belong to a field. The two 409s carry no machine-readable field, so they are
 * matched on the backend's message (a backend wording change only moves them to the form alert).
 */
export function serverFieldErrors(error: ApiError): EventFormErrors {
  if (error.status === 409) {
    if (/\bcode\b/i.test(error.message)) return { code: error.message };
    if (/capacity|already booked/i.test(error.message)) return { capacity: error.message };
    return {};
  }
  const errors: EventFormErrors = {};
  for (const [path, message] of Object.entries(error.fieldErrors())) {
    const field = SERVER_FIELDS[path];
    if (field && !errors[field]) errors[field] = message;
  }
  return errors;
}
