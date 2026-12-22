import { useId, useRef, useState, type FormEvent } from 'react';
import type { EventCategory, EventSort } from '../api/types';
import { EVENT_SORTS } from '../api/types';
import { validateFilters, type EventQuery, type FilterErrors } from '../lib/eventQuery';
import { Icon } from './Icon';
import { Button } from './ui/Button';
import { inputClasses } from './ui/fieldStyles';
import { TextField } from './ui/TextField';

const SORT_OPTIONS: { value: EventSort; label: string }[] = [
  { value: 'dateTime', label: 'Date: soonest first' },
  { value: '-dateTime', label: 'Date: latest first' },
  { value: 'ticketPrice', label: 'Price: low to high' },
  { value: '-ticketPrice', label: 'Price: high to low' },
  { value: 'name', label: 'Name: A to Z' },
  { value: '-name', label: 'Name: Z to A' },
  { value: '-createdAt', label: 'Newly added' },
];

const CATEGORY_OPTIONS: { value: EventCategory | ''; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'concert', label: 'Concerts' },
  { value: 'conference', label: 'Conferences' },
  { value: 'sports', label: 'Sports' },
  { value: 'theatre', label: 'Theatre' },
];

const isSort = (value: string): value is EventSort =>
  (EVENT_SORTS as readonly string[]).includes(value);

/** Search box. Its text follows the URL (back/forward, "Clear filters") but is only applied on submit. */
export function SearchForm({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const id = useId();
  const [text, setText] = useState(value);
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    setSynced(value);
    setText(value);
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    onSearch(text.trim());
  }

  return (
    <form role="search" onSubmit={handleSubmit} className="flex w-full max-w-2xl gap-2">
      <label htmlFor={id} className="sr-only">
        Search by event name
      </label>
      <div className="relative flex-1">
        <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-muted">
          <Icon name="search" className="size-5" />
        </span>
        <input
          id={id}
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search events by name"
          enterKeyHint="search"
          maxLength={200}
          className={inputClasses(false, 'min-h-12 pl-11 text-base shadow-sm')}
        />
      </div>
      <Button type="submit" className="min-h-12 px-6">
        Search
      </Button>
    </form>
  );
}

/** A single-choice filter shown as chips: real radio buttons (arrow keys work), styled through the label. */
export function ChoiceChips<T extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value || 'all'}
            className="inline-flex min-h-10 cursor-pointer items-center rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-ink transition-colors select-none hover:bg-sunken has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-canvas has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus"
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function CategoryChips({
  value,
  onChange,
}: {
  value: EventCategory | '';
  onChange: (category: EventCategory | '') => void;
}) {
  return (
    <ChoiceChips legend="Category" options={CATEGORY_OPTIONS} value={value} onChange={onChange} />
  );
}

export function SortSelect({
  value,
  onChange,
}: {
  value: EventSort;
  onChange: (sort: EventSort) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-sm font-medium whitespace-nowrap text-muted">
        Sort by
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => {
          if (isSort(e.target.value)) onChange(e.target.value);
        }}
        className={inputClasses(false, 'min-h-10 w-auto cursor-pointer py-0 pr-9 text-sm')}
      >
        {SORT_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

type Draft = Pick<EventQuery, 'venue' | 'from' | 'to' | 'min' | 'max' | 'includePast'>;

const draftOf = (query: EventQuery): Draft => ({
  venue: query.venue,
  from: query.from,
  to: query.to,
  min: query.min,
  max: query.max,
  includePast: query.includePast,
});

const sameDraft = (a: Draft, b: Draft) =>
  a.venue === b.venue &&
  a.from === b.from &&
  a.to === b.to &&
  a.min === b.min &&
  a.max === b.max &&
  a.includePast === b.includePast;

/** "More filters": venue, dates, price range in rupees, past events. Validated before it touches the URL. */
export function FiltersPanel({
  id,
  open,
  query,
  onApply,
}: {
  id: string;
  open: boolean;
  query: EventQuery;
  onApply: (draft: Draft) => void;
}) {
  const applied = draftOf(query);
  const [draft, setDraft] = useState<Draft>(applied);
  const [synced, setSynced] = useState<Draft>(applied);
  const [errors, setErrors] = useState<FilterErrors>({});
  if (!sameDraft(synced, applied)) {
    // The URL changed (back/forward, "Clear filters"): show what is applied now.
    setSynced(applied);
    setDraft(applied);
    setErrors({});
  }

  const fromRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const minRef = useRef<HTMLInputElement>(null);
  const maxRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed: Draft = {
      ...draft,
      venue: draft.venue.trim(),
      min: draft.min.trim(),
      max: draft.max.trim(),
    };
    const found = validateFilters({ ...query, ...trimmed });
    setErrors(found);
    const fields = { from: fromRef, to: toRef, min: minRef, max: maxRef };
    const first = (['from', 'to', 'min', 'max'] as const).find((key) => found[key]);
    if (first) {
      fields[first].current?.focus();
      return;
    }
    onApply(trimmed);
  }

  function clearAll() {
    const cleared: Draft = { venue: '', from: '', to: '', min: '', max: '', includePast: false };
    setDraft(cleared);
    setErrors({});
    onApply(cleared);
  }

  return (
    <form
      id={id}
      hidden={!open}
      onSubmit={handleSubmit}
      noValidate
      aria-label="More filters"
      className="mt-4 grid gap-4 rounded-card border border-line bg-surface p-5 shadow-card sm:grid-cols-2 lg:grid-cols-3"
    >
      <TextField
        label="Venue"
        value={draft.venue}
        onChange={(e) => set('venue', e.target.value)}
        placeholder="e.g. Raipur"
        maxLength={200}
      />
      <TextField
        ref={fromRef}
        type="date"
        label="From date"
        value={draft.from}
        onChange={(e) => set('from', e.target.value)}
        error={errors.from}
      />
      <TextField
        ref={toRef}
        type="date"
        label="To date"
        value={draft.to}
        min={draft.from || undefined}
        onChange={(e) => set('to', e.target.value)}
        error={errors.to}
      />
      <TextField
        ref={minRef}
        label="Min price (₹)"
        inputMode="decimal"
        value={draft.min}
        onChange={(e) => set('min', e.target.value)}
        placeholder="0"
        error={errors.min}
      />
      <TextField
        ref={maxRef}
        label="Max price (₹)"
        inputMode="decimal"
        value={draft.max}
        onChange={(e) => set('max', e.target.value)}
        placeholder="Any"
        error={errors.max}
      />
      <label className="flex min-h-11 cursor-pointer items-center gap-3 self-end text-sm font-medium text-ink">
        <input
          type="checkbox"
          checked={draft.includePast}
          onChange={(e) => set('includePast', e.target.checked)}
          className="size-5 cursor-pointer rounded accent-primary"
        />
        Include past events
      </label>
      <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4 sm:col-span-2 lg:col-span-3">
        <Button variant="ghost" onClick={clearAll}>
          Clear all
        </Button>
        <Button type="submit">Apply filters</Button>
      </div>
    </form>
  );
}
