const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

interface Day {
  year: number;
  month: number;
  day: number;
}

/** "YYYY-MM-DD" (what <input type="date"> produces) -> parts, or null if it is not a real day. */
export function parseDay(value: string): Day | null {
  const match = DAY_PATTERN.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

const offsetFormatters = new Map<string, Intl.DateTimeFormat>();

/** Offset of `timeZone` from UTC (ms) at the instant `utcMs`. */
function zoneOffset(utcMs: number, timeZone: string): number {
  let formatter = offsetFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    offsetFormatters.set(timeZone, formatter);
  }
  const p: Record<string, number> = {};
  for (const part of formatter.formatToParts(new Date(utcMs))) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  const wallAsUtc = Date.UTC(
    p.year ?? 0,
    (p.month ?? 1) - 1,
    p.day ?? 1,
    p.hour ?? 0,
    p.minute ?? 0,
    p.second ?? 0,
  );
  const wholeSeconds = utcMs - (((utcMs % 1000) + 1000) % 1000);
  return wallAsUtc - wholeSeconds;
}

/** UTC instant of midnight at the start of `day` in `timeZone` (two passes handle DST changes). */
function zonedMidnight({ year, month, day }: Day, timeZone: string): number {
  const guess = Date.UTC(year, month - 1, day);
  const first = guess - zoneOffset(guess, timeZone);
  const second = guess - zoneOffset(first, timeZone);
  return second;
}

/** First instant of a calendar day at the venue, as ISO (for dateFrom). */
export function zonedDayStart(value: string, timeZone: string): string | null {
  const day = parseDay(value);
  return day ? new Date(zonedMidnight(day, timeZone)).toISOString() : null;
}

/** Last millisecond of a calendar day at the venue, as ISO (for dateTo, which the API treats as inclusive). */
export function zonedDayEnd(value: string, timeZone: string): string | null {
  const day = parseDay(value);
  if (!day) return null;
  const next = new Date(Date.UTC(day.year, day.month - 1, day.day + 1));
  const nextDay = {
    year: next.getUTCFullYear(),
    month: next.getUTCMonth() + 1,
    day: next.getUTCDate(),
  };
  return new Date(zonedMidnight(nextDay, timeZone) - 1).toISOString();
}

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * "YYYY-MM-DD" + "HH:MM" (what <input type="date"> and <input type="time"> produce), read as wall-clock
 * time in `timeZone`, -> the ISO instant the API stores. null when either value is not real.
 */
export function zonedDateTimeToIso(day: string, time: string, timeZone: string): string | null {
  const parsedDay = parseDay(day);
  const match = TIME_PATTERN.exec(time);
  if (!parsedDay || !match) return null;
  const { year, month, day: date } = parsedDay;
  const guess = Date.UTC(year, month - 1, date, Number(match[1]), Number(match[2]));
  const first = guess - zoneOffset(guess, timeZone);
  return new Date(guess - zoneOffset(first, timeZone)).toISOString();
}

const pad = (value: number) => String(value).padStart(2, '0');

/** The ISO instant -> the date and time inputs, as wall-clock time in `timeZone` (minutes precision). */
export function isoToZonedInputs(iso: string, timeZone: string): { date: string; time: string } {
  const utcMs = new Date(iso).getTime();
  const wall = new Date(utcMs + zoneOffset(utcMs, timeZone));
  return {
    date: `${wall.getUTCFullYear()}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())}`,
    time: `${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}`,
  };
}
