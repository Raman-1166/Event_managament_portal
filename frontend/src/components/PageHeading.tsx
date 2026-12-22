import type { ReactNode } from 'react';

/** The page's single h1. AppLayout moves focus here after each route change (tabIndex=-1). */
export function PageHeading({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <h1
      id="page-heading"
      tabIndex={-1}
      className={`font-display text-[2rem] leading-[1.1] font-semibold tracking-tight text-ink focus:outline-none sm:text-[2.6rem] ${className}`}
    >
      {children}
    </h1>
  );
}
