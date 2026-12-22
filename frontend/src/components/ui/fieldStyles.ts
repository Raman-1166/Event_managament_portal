import type { ReactNode } from 'react';

/** Shared input look. Borders use the full-strength field token: 3.8:1 (light) / 4.0:1 (dark), above WCAG 1.4.11's 3:1. */
export const inputClasses = (invalid: boolean, extra = '') =>
  [
    'block w-full min-h-11 rounded-control border bg-surface px-3.5 text-[0.95rem] text-ink',
    'placeholder:text-muted transition-colors',
    'focus:outline-2 focus:outline-offset-0 focus:outline-focus',
    'disabled:cursor-not-allowed disabled:bg-sunken',
    invalid ? 'border-danger' : 'border-line-strong',
    extra,
  ].join(' ');

/** The aria props that tie a control to its hint and error (ids as rendered by FieldMessages; same wiring as TextField). */
export function fieldAria(id: string, hint: ReactNode, error: string | undefined) {
  const describedBy =
    [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  return { 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy } as const;
}
