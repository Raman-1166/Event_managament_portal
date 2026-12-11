import type { EventCategory } from '../types/api';

const CATEGORY_STYLES: Record<EventCategory, string> = {
  concert: 'border-fuchsia-500/30 bg-fuchsia-500/15 text-fuchsia-300',
  conference: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
  sports: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  theatre: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
};

export function CategoryBadge({ category }: { category: EventCategory }) {
  const style = CATEGORY_STYLES[category] ?? 'border-slate-700 bg-slate-800 text-slate-300';
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${style}`}
    >
      {category}
    </span>
  );
}
