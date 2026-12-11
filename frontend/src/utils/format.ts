export function formatCurrency(minorUnits: number): string {
  return (minorUnits / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
  });
}

export function formatDateTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return 'Invalid date';
  }
  return date.toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function isEventStarted(dateTime: string, now: Date = new Date()): boolean {
  return new Date(dateTime).getTime() <= now.getTime();
}

export function toDateTimeLocalInput(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

export function centsToDollarsString(minorUnits: number): string {
  return (minorUnits / 100).toFixed(2);
}

export function dollarsToCents(value: string | number): number {
  const numeric = typeof value === 'number' ? value : Number.parseFloat(value);
  if (Number.isNaN(numeric)) {
    return Number.NaN;
  }
  return Math.round(numeric * 100);
}
