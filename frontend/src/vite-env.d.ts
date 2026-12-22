/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** API base URL. Default "/api" (same origin; the dev server proxies it). */
  readonly VITE_API_BASE_URL?: string;
  /** Product name in the header and page titles. Default "Marquee". */
  readonly VITE_APP_NAME?: string;
  /** IANA time zone used to show event times. Default "Asia/Kolkata". */
  readonly VITE_EVENT_TIME_ZONE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
