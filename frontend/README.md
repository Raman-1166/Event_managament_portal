# Marquee: event ticket booking (frontend)

The web app for the event ticket booking API (`../backend`). Phase 3:

- **Guests (delivery 1):** login/register, events list (search · category · sort · filters · pages),
  event detail, booking (with `Idempotency-Key`) and My bookings (with the cancellation window).
- **Admins (delivery 2):** a list of every event (status chips · search · sort), create and edit
  (description, image URL, IST date and time, capacity), publish / back to draft / mark as completed,
  add seats and delete, each action offered only when the backend's rules allow it.

React 19 · Vite 8 · Tailwind CSS 4 · React Router 7 · Axios · Vitest 5 + React Testing Library + MSW 3

## Requirements

- **Node.js ≥ 22.12** (Vite 8, Vitest 5 and jsdom 31 need it; Node 20 is not enough)
- The backend running on `http://localhost:4000` (its default `PORT`)

## Getting started

```bash
cd frontend
npm ci
cp .env.example .env        # optional: the defaults work with the backend on :4000
npm run dev                 # http://localhost:5173 (/api is proxied to the backend)
```

## Scripts

| Script                   | What it does                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| `npm run dev`            | Dev server with HMR; `/api` → `API_PROXY_TARGET`                                                |
| `npm run build`          | Type-check (`tsc -b`), then production build into `dist/`                                       |
| `npm run preview`        | Serve `dist/` (same `/api` proxy) to try the production build                                   |
| `npm test`               | All tests once (jsdom + MSW, about 2 min)                                                       |
| `npm run test:watch`     | Tests in watch mode                                                                             |
| `npm run test:coverage`  | Tests + V8 coverage                                                                             |
| `npm run lint`           | ESLint (typescript-eslint, react-hooks 7, jsx-a11y)                                             |
| `npm run typecheck`      | `tsc -b` (app, tests and Vite config)                                                           |
| `npm run format[:check]` | Prettier (skips `.gitignore` entries such as `dist/`, plus the monorepo's `../.prettierignore`) |

## Configuration

| Variable               | Shipped to browser | Default                 | Purpose                                                        |
| ---------------------- | ------------------ | ----------------------- | -------------------------------------------------------------- |
| `VITE_API_BASE_URL`    | yes                | `/api`                  | API base. Another origin needs `CORS_ORIGIN` on the backend    |
| `VITE_APP_NAME`        | yes                | `Marquee`               | Name in the header and page titles                             |
| `VITE_EVENT_TIME_ZONE` | yes                | `Asia/Kolkata`          | Time zone used for every event time                            |
| `API_PROXY_TARGET`     | no (dev/preview)   | `http://localhost:4000` | Where `/api` is proxied                                        |
| `DEV_ALLOWED_HOSTS`    | no (dev/preview)   | (none)                  | Extra hostnames for tunnels/preview hosts, e.g. `.example.dev` |

`VITE_*` values end up in the bundle: never put secrets there.

## How it is built

```
src/
  api/          axios instance (JWT interceptor, 15 s timeout), typed endpoints, ApiError
  auth/         session store (localStorage + cross-tab sync + auto-expiry), provider, route guards
  lib/          pure logic: money/date formatting, list query <-> URL, booking rules, idempotency
                keys, safe ?next= redirects, useQuery (race-safe fetching), theme
  components/   layout, event card/poster, filters, pager, ticket stepper, booking panel/card, ui/*,
                admin/* (event form, list row, status badge)
  pages/        one file per route (+ co-located *.test.tsx); admin/ for /admin/*
  test/         MSW server, fixtures (fixed clock: 2027-01-15 10:00 IST), render helpers, axe helper
```

- **The list state lives in the URL** (`?q=&category=&sort=&page=`…): shareable, back/forward work,
  and the detail page's "All events" link returns to the same list.
- **Money** comes from the API in paise and is shown in rupees (`₹1,499`, `Free`). **Times** are
  always shown in IST, whatever the device time zone.
- **Bookings** send an `Idempotency-Key` (UUID v4) per attempt. When the outcome is unknown
  (network error, timeout, 5xx), the retry reuses the key, so it cannot double-book. Any
  definite answer, or a changed ticket count, starts a new key.
- **Session:** only a 401 for the _current_ token ends the session ("Your session expired" + a way
  back via `?next=`). Logout clears the session locally first, then revokes the token on the server
  as a best effort.
- **Cancellation** shows the backend's `cancellableUntil` deadline and asks to confirm inline
  ("Keep booking" / "Yes, cancel booking").
- **Admin screens** live under `/admin` (only for `role: ADMIN`; the backend checks the role on
  every admin request, the UI guard only hides what would be refused). `lib/eventAdmin.ts` mirrors
  the backend's status rules, so each action is either offered or explained ("It can't go back to
  draft while 39 seats are booked."). The server still has the last word: a refusal is shown as an
  alert and the event is reloaded.
- **Event form:** the date and time are entered as venue time (IST) and sent as UTC; rupees become
  integer paise without floating-point maths; editing sends only the fields that changed. API
  validation errors (`details[].path`) and known 409s (taken code, capacity below bookings) are
  shown on their fields, and focus goes to the first error.
- **Guest lists** always ask for `status=PUBLISHED`, so an admin browsing as a guest sees what
  guests see (drafts are listed only under `/admin`).

## Testing

- Every page is tested through the **real route tree and providers**. Only the network is
  mocked: MSW with `onUnhandledFrame: 'error'`, so an unexpected request fails the test.
- **Fixed clock** (`AppProviders clock`), so dates, "upcoming" and the cancellation window are
  deterministic.
- **axe-core** runs in the page specs. jsdom computes no styles, so `color-contrast` is checked
  separately in a real browser (see `audit/harness/scripts/phase3-axe.py`).

## Accessibility

WCAG 2.2 AA is the target:

- Skip link; focus moves to the new page's heading on navigation.
- Visible focus rings.
- Target sizes: 44 px main controls, 40 px compact ones (chips, sort, small buttons), 24 px for
  inline links (WCAG 2.2's minimum).
- No horizontal scrolling down to 320 px wide.
- Light/dark themes with checked contrast; `prefers-reduced-motion` is respected.
- Errors are tied to their fields (`aria-describedby`), and focus moves to the first one on submit.
- `scroll-padding-top` keeps a focused field from hiding under the sticky header (WCAG 2.2 SC 2.4.11).

## Known limitations

- Two admin rules are stricter in the UI than in the backend: seats can't be added once an event has
  started, and an edited start date must be in the future (except for completed events). A direct
  API call can still do both; move the rules into the backend if they should be enforced.

- The JWT is stored in `localStorage`, so it is readable by any XSS. Planned: an httpOnly refresh
  cookie plus a short-lived access token in memory (Phase 5), together with a strict CSP.
- ESLint stays on 9.x (now end of life) until `eslint-plugin-jsx-a11y` supports ESLint 10.
  TypeScript is pinned to 5.9 for `typescript-eslint`.
