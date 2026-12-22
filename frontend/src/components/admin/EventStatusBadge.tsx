import type { EventStatus } from '../../api/types';
import { StatusBadge } from '../SeatsBadge';

const BADGES = {
  DRAFT: { label: 'Draft', tone: 'warning' },
  PUBLISHED: { label: 'Published', tone: 'success' },
  COMPLETED: { label: 'Completed', tone: 'muted' },
} as const satisfies Record<EventStatus, { label: string; tone: string }>;

export function EventStatusBadge({ status }: { status: EventStatus }) {
  return <StatusBadge {...BADGES[status]} />;
}
