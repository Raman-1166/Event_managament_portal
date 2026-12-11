import type { Clock } from '../types/domain';

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
