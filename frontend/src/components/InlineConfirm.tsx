import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Button } from './ui/Button';
import { Spinner } from './ui/Spinner';

/**
 * The inline "are you sure?" step (same pattern as cancelling a booking): a labelled group that
 * focuses the safe choice when it opens. The caller returns focus to its trigger on "keep".
 */
export function InlineConfirm({
  question,
  children,
  keepLabel,
  confirmLabel,
  pendingLabel,
  pending,
  tone = 'danger',
  onKeep,
  onConfirm,
}: {
  question: string;
  children?: ReactNode;
  keepLabel: string;
  confirmLabel: string;
  pendingLabel: string;
  pending: boolean;
  /** danger: irreversible and destructive. primary: final but expected (e.g. completing an event). */
  tone?: 'danger' | 'primary';
  onKeep: () => void;
  onConfirm: () => void;
}) {
  const questionId = useId();
  const keepRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keepRef.current?.focus();
  }, []);

  return (
    <div
      role="group"
      aria-labelledby={questionId}
      className={`rounded-control border p-4 ${
        tone === 'danger' ? 'border-danger/30 bg-danger-soft' : 'border-line-strong/40 bg-sunken'
      }`}
    >
      <p id={questionId} className="font-semibold text-ink">
        {question}
      </p>
      {children ? <p className="mt-1 text-sm text-ink">{children}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button ref={keepRef} variant="secondary" size="sm" onClick={onKeep} disabled={pending}>
          {keepLabel}
        </Button>
        <Button variant={tone} size="sm" onClick={onConfirm} disabled={pending}>
          {pending ? (
            <>
              <Spinner />
              {pendingLabel}
            </>
          ) : (
            confirmLabel
          )}
        </Button>
      </div>
    </div>
  );
}
