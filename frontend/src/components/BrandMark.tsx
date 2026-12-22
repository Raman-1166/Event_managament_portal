/** Logo: an "M" under a row of marquee bulbs (same drawing as public/favicon.svg). */
export function BrandMark({ className = 'size-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="14" fill="#1F1B18" />
      <path d="M14 46V20h9l9 14 9-14h9v26h-8V32l-8 12h-4l-8-12v14z" fill="#FAF7F2" />
      <g fill="#E8603F">
        {[14, 25, 36, 47].map((cx) => (
          <circle key={`t${cx}`} cx={cx} cy="10" r="3" />
        ))}
        {[14, 25, 36, 47].map((cx) => (
          <circle key={`b${cx}`} cx={cx} cy="55" r="3" />
        ))}
      </g>
    </svg>
  );
}

/** A strip of bulbs used as a divider: purely decorative. */
export function BulbStrip({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`h-2 bg-[radial-gradient(circle,var(--color-accent)_2.2px,transparent_2.8px)] bg-[length:18px_8px] bg-repeat-x opacity-80 ${className}`}
    />
  );
}
