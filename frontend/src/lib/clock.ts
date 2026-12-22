import { createContext, use } from 'react';

/** Same idea as the backend's injected Clock: tests pin "now" instead of faking timers. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

export const ClockContext = createContext<Clock>(systemClock);

export function useClock(): Clock {
  return use(ClockContext);
}

export function useNow(): Date {
  return use(ClockContext).now();
}
