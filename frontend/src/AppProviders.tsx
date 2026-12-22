import type { ReactNode } from 'react';
import { AuthProvider } from './auth/AuthProvider';
import { ClockContext, systemClock, type Clock } from './lib/clock';

export function AppProviders({
  children,
  clock = systemClock,
}: {
  children: ReactNode;
  clock?: Clock;
}) {
  return (
    <ClockContext value={clock}>
      <AuthProvider>{children}</AuthProvider>
    </ClockContext>
  );
}
