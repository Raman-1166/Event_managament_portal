import { seatsLabel, type Tone } from '../lib/format';

const TONES: Record<Tone, string> = {
  neutral: 'bg-sunken text-muted',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
};

export function SeatsBadge({
  seatsAvailable,
  totalSeats,
}: {
  seatsAvailable: number;
  totalSeats: number;
}) {
  const { text, tone } = seatsLabel(seatsAvailable, totalSeats);
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${TONES[tone]}`}
    >
      {text}
    </span>
  );
}

type StatusTone = 'success' | 'neutral' | 'muted' | 'warning';

const STATUS_TONES: Record<StatusTone, string> = {
  success: 'bg-success-soft text-success',
  neutral: 'bg-sunken text-ink',
  muted: 'bg-sunken text-muted',
  // Same pair as the "Only N left" seats badge (checked with axe in Chromium, both themes).
  warning: 'bg-warning-soft text-warning',
};

export function StatusBadge({ label, tone }: { label: string; tone: StatusTone }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_TONES[tone]}`}
    >
      {label}
    </span>
  );
}
