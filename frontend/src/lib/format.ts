import type { EventCategory } from '../api/types';
import { config } from '../config';

const LOCALE = 'en-IN';

/** Integer minor units (paise) -> "₹1,499" / "₹1,499.50" / "Free". Indian digit grouping (₹1,00,000). */
export function formatMoney(minor: number, currency = 'INR'): string {
  if (minor === 0) return 'Free';
  const digits = minor % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat(LOCALE, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(minor / 100);
}

type DateParts = Partial<Record<Intl.DateTimeFormatPartTypes, string>>;

const formatters = new Map<string, Intl.DateTimeFormat>();

// Parts are assembled by hand: ICU versions disagree on literals ("13 Feb 2027" vs "13 Feb, 2027").
function dateParts(
  value: string | Date,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
): DateParts {
  const cacheKey = `${timeZone}|${JSON.stringify(options)}`;
  let formatter = formatters.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(LOCALE, { timeZone, ...options });
    formatters.set(cacheKey, formatter);
  }
  const parts: DateParts = {};
  for (const part of formatter.formatToParts(new Date(value))) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  return parts;
}

/** "Sat, 13 Feb 2027, 7:30 pm IST", in the venue's time zone. */
export function formatEventDateTime(
  value: string | Date,
  timeZone: string = config.eventTimeZone,
): string {
  const p = dateParts(value, timeZone, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  });
  const zone = p.timeZoneName ? ` ${p.timeZoneName}` : '';
  return `${p.weekday}, ${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${p.dayPeriod?.toLowerCase() ?? ''}${zone}`;
}

/** "10 Jan 2027" */
export function formatShortDate(
  value: string | Date,
  timeZone: string = config.eventTimeZone,
): string {
  const p = dateParts(value, timeZone, { day: 'numeric', month: 'short', year: 'numeric' });
  return `${p.day} ${p.month} ${p.year}`;
}

/** Parts for the date tile on posters and booking cards: { day: '13', month: 'FEB', weekday: 'SAT' }. */
export function formatDateTile(value: string | Date, timeZone: string = config.eventTimeZone) {
  const p = dateParts(value, timeZone, { weekday: 'short', day: 'numeric', month: 'short' });
  return {
    day: p.day ?? '',
    month: (p.month ?? '').slice(0, 3).toUpperCase(),
    weekday: (p.weekday ?? '').slice(0, 3).toUpperCase(),
  };
}

/** Short name of the zone ("IST") for footers and hints. */
export function timeZoneLabel(timeZone: string = config.eventTimeZone): string {
  return dateParts(new Date(), timeZone, { timeZoneName: 'short' }).timeZoneName ?? timeZone;
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "in 20 minutes", "tomorrow", "in 3 days", "in 4 weeks", "2 days ago". */
export function formatRelativeTime(value: string | Date, now: Date): string {
  const diff = new Date(value).getTime() - now.getTime();
  const abs = Math.abs(diff);
  if (abs < HOUR) return relative.format(Math.round(diff / MINUTE), 'minute');
  if (abs < DAY) return relative.format(Math.round(diff / HOUR), 'hour');
  if (abs < 7 * DAY) return relative.format(Math.round(diff / DAY), 'day');
  if (abs < 30 * DAY) return relative.format(Math.round(diff / (7 * DAY)), 'week');
  if (abs < 365 * DAY) return relative.format(Math.round(diff / (30 * DAY)), 'month');
  return relative.format(Math.round(diff / (365 * DAY)), 'year');
}

export type Tone = 'neutral' | 'warning' | 'danger';

/** "Only 3 seats left" once 10 or fewer seats, or 10% or less of the venue, remain. */
export function seatsLabel(
  seatsAvailable: number,
  totalSeats: number,
): { text: string; tone: Tone } {
  if (seatsAvailable <= 0) return { text: 'Sold out', tone: 'danger' };
  const noun = seatsAvailable === 1 ? 'seat' : 'seats';
  if (seatsAvailable <= 10 || seatsAvailable <= totalSeats * 0.1) {
    return { text: `Only ${seatsAvailable} ${noun} left`, tone: 'warning' };
  }
  return { text: `${seatsAvailable} seats left`, tone: 'neutral' };
}

/** Short reference customers can read out: first 8 characters of the booking id. */
export function bookingRef(id: string): string {
  return id
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 8)
    .toUpperCase();
}

export const pluralize = (count: number, singular: string, plural = `${singular}s`) =>
  `${count} ${count === 1 ? singular : plural}`;

const CATEGORY_LABELS: Record<EventCategory, string> = {
  concert: 'Concert',
  conference: 'Conference',
  sports: 'Sports',
  theatre: 'Theatre',
};

export const categoryLabel = (category: EventCategory) => CATEGORY_LABELS[category] ?? category;

const ISO_INSTANT = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})/g;

/** Server messages may carry raw ISO instants ("deadline 2027-01-15T03:30:00.000Z"): show them in IST. */
export function humanizeTimestamps(
  message: string,
  timeZone: string = config.eventTimeZone,
): string {
  return message.replace(ISO_INSTANT, (iso) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : formatEventDateTime(date, timeZone);
  });
}
