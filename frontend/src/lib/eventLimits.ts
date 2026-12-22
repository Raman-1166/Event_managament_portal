// Limits the Phase 2 backend enforces (config/eventRules.ts, eventFieldSchemas.ts). Checking them in the
// form only saves a round trip: the server still validates everything.

/** Sanity cap on one event's capacity. */
export const MAX_CAPACITY = 1_000_000;
/** Prisma Int (signed 32-bit): the largest ticketPrice in paise (₹2,14,74,836.47). */
export const MAX_PRICE_PAISE = 2_147_483_647;
export const MAX_DESCRIPTION_LENGTH = 2000;
export const MAX_IMAGE_URL_LENGTH = 2048;

// UI-only input limits: the backend has none for these (see PHASE3_REPORT.md, Delivery 2).
export const MAX_NAME_LENGTH = 200;
export const MAX_CODE_LENGTH = 40;
export const MAX_VENUE_LENGTH = 200;

/** 1000000 -> "10,00,000" (Indian digit grouping, as everywhere else in the UI). */
export const grouped = (value: number) => value.toLocaleString('en-IN');
