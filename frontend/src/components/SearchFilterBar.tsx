import { RotateCcw, Search } from 'lucide-react';
import { EVENT_CATEGORIES, type EventCategory } from '../types/api';
import type { SearchFilterValues } from '../types/filters';

interface SearchFilterBarProps {
  values: SearchFilterValues;
  onChange: (next: SearchFilterValues) => void;
  onReset: () => void;
}

export function SearchFilterBar({ values, onChange, onReset }: SearchFilterBarProps) {
  const updateField = <K extends keyof SearchFilterValues>(
    field: K,
    value: SearchFilterValues[K],
  ) => {
    onChange({ ...values, [field]: value });
  };

  const hasActiveFilters = Object.values(values).some((val) => val !== '');

  const inputClass =
    'w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40';

  return (
    <section
      aria-label="Search and filter events"
      className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="filter-name" className="mb-1 block text-xs font-medium text-slate-400">
            Event name
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
              aria-hidden="true"
            />
            <input
              id="filter-name"
              type="text"
              value={values.name}
              onChange={(e) => updateField('name', e.target.value)}
              placeholder="Search event name..."
              className={`${inputClass} pl-9`}
            />
          </div>
        </div>

        <div>
          <label htmlFor="filter-venue" className="mb-1 block text-xs font-medium text-slate-400">
            Venue
          </label>
          <input
            id="filter-venue"
            type="text"
            value={values.venue}
            onChange={(e) => updateField('venue', e.target.value)}
            placeholder="Search venue..."
            className={inputClass}
          />
        </div>

        <div>
          <label
            htmlFor="filter-category"
            className="mb-1 block text-xs font-medium text-slate-400"
          >
            Category
          </label>
          <select
            id="filter-category"
            value={values.category}
            onChange={(e) => updateField('category', e.target.value as EventCategory | '')}
            className={inputClass}
          >
            <option value="">All categories</option>
            {EVENT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat.charAt(0).toUpperCase() + cat.slice(1)}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor="filter-min-price"
              className="mb-1 block text-xs font-medium text-slate-400"
            >
              Min Price ($)
            </label>
            <input
              id="filter-min-price"
              type="number"
              min="0"
              step="0.01"
              value={values.minPrice}
              onChange={(e) => updateField('minPrice', e.target.value)}
              placeholder="0"
              className={inputClass}
            />
          </div>
          <div>
            <label
              htmlFor="filter-max-price"
              className="mb-1 block text-xs font-medium text-slate-400"
            >
              Max Price ($)
            </label>
            <input
              id="filter-max-price"
              type="number"
              min="0"
              step="0.01"
              value={values.maxPrice}
              onChange={(e) => updateField('maxPrice', e.target.value)}
              placeholder="500"
              className={inputClass}
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="filter-date-from"
            className="mb-1 block text-xs font-medium text-slate-400"
          >
            From date
          </label>
          <input
            id="filter-date-from"
            type="date"
            value={values.dateFrom}
            onChange={(e) => updateField('dateFrom', e.target.value)}
            className={inputClass}
          />
        </div>

        <div>
          <label htmlFor="filter-date-to" className="mb-1 block text-xs font-medium text-slate-400">
            To date
          </label>
          <input
            id="filter-date-to"
            type="date"
            value={values.dateTo}
            onChange={(e) => updateField('dateTo', e.target.value)}
            className={inputClass}
          />
        </div>

        <div className="flex items-end sm:col-span-2 lg:col-span-2 lg:justify-end">
          <button
            type="button"
            onClick={onReset}
            disabled={!hasActiveFilters}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Reset filters
          </button>
        </div>
      </div>
    </section>
  );
}
