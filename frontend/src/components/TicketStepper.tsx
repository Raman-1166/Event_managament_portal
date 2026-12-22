import { useId, useState } from 'react';
import { Icon } from './Icon';

const stepButton =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-control border border-line-strong bg-surface text-ink transition-colors hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

interface TicketStepperProps {
  value: number;
  max: number;
  onChange: (value: number) => void;
  hint: string;
  disabled?: boolean;
}

/** − [n] + with a typed value clamped to 1..max when the field loses focus (or on Enter). */
export function TicketStepper({
  value,
  max,
  onChange,
  hint,
  disabled = false,
}: TicketStepperProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const [text, setText] = useState(String(value));
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    // The value changed from outside (buttons, reset): show it.
    setShown(value);
    setText(String(value));
  }

  function commit(raw: string) {
    const typed = Math.round(Number(raw));
    const next =
      raw.trim() !== '' && Number.isFinite(typed) ? Math.min(Math.max(typed, 1), max) : value;
    setText(String(next));
    if (next !== value) onChange(next);
  }

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">
        Tickets
      </label>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={stepButton}
          aria-label="Remove one ticket"
          disabled={disabled || value <= 1}
          onClick={() => onChange(value - 1)}
        >
          <Icon name="minus" />
        </button>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          max={max}
          step={1}
          value={text}
          disabled={disabled}
          aria-describedby={hintId}
          onChange={(e) => setText(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault(); // never submit (book) from the count field
              commit(e.currentTarget.value);
            }
          }}
          className="min-h-11 w-20 rounded-control border border-line-strong bg-surface text-center font-display text-xl font-semibold text-ink [appearance:textfield] focus:outline-2 focus:outline-offset-0 focus:outline-focus [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <button
          type="button"
          className={stepButton}
          aria-label="Add one ticket"
          disabled={disabled || value >= max}
          onClick={() => onChange(value + 1)}
        >
          <Icon name="plus" />
        </button>
      </div>
      <p id={hintId} className="mt-1.5 text-sm text-muted">
        {hint}
      </p>
    </div>
  );
}
