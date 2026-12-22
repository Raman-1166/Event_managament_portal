const env = import.meta.env;

export const config = {
  apiBaseUrl: env.VITE_API_BASE_URL || '/api',
  appName: env.VITE_APP_NAME || 'Marquee',
  /** Events happen at Indian venues: show their times in IST whatever the browser's zone is. */
  eventTimeZone: env.VITE_EVENT_TIME_ZONE || 'Asia/Kolkata',
  /** 12 = 4 rows of the 3-column grid (backend default 20, max 100). */
  pageSize: 12,
  requestTimeoutMs: 15_000,
} as const;
