export const ROLES = ['USER', 'ORGANIZER', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const EVENT_CATEGORIES = ['concert', 'conference', 'sports', 'theatre'] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const BOOKING_STATUSES = ['CONFIRMED', 'CANCELLED'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: Role;
}

export interface Clock {
  now(): Date;
}
