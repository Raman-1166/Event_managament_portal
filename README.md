# Event Ticket Booking System (EventPass)

A full-stack **Event Ticket Booking System** built using strict **Test-Driven Development (Red-Green-Refactor)**. It provides JWT-authenticated event discovery, multi-criteria search, transactional ticket booking and cancellation with concurrency protection, and an admin event management dashboard.

---

## Core Business Guarantees

- **Role Separation**: Public registration (`POST /api/auth/register`) always assigns `USER`. Admin accounts are provisioned via the idempotent seed script (`npm run seed`) using `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
- **Unique Event Codes**: Creating or updating an event to a code already used by another event returns `409 CONFLICT`; updating an event while keeping its own code succeeds.
- **Event Deletion Policy**: Deleting an event that already has bookings returns `409 CONFLICT` (`"Cannot delete an event that has existing bookings"`). This preserves booking records and historical `totalPrice` snapshots instead of silently cancelling or removing user reservations.
- **Transactional Atomicity**: Booking (`POST /api/events/:id/book`) and cancellation (`POST /api/bookings/:id/cancel`) execute inside database transactions with conditional updates (`seatsAvailable >= tickets` and `dateTime > now` for booking; `status === 'CONFIRMED'` for cancellation) and SQLite retry handling so parallel requests cannot oversell or double-restore seats.
- **Price Snapshots**: `Booking.totalPrice` stores `ticketPrice * tickets` at booking time, ensuring later event price updates do not alter existing bookings.
- **Deterministic Time (`Clock` Injection)**: Time-dependent checks (upcoming listings, booking past events, cancelling started events) accept an injected `Clock` (`now()`) rather than relying on global timer mocking.
- **Minor Currency Units**: `Event.ticketPrice` and `Booking.totalPrice` are stored as integer minor units (e.g. cents/paise).

---

## Tech Stack

### Backend (`/backend`)

- **Runtime & Framework**: Node.js, TypeScript, Express
- **ORM & Database**: Prisma ORM (`@prisma/client`), SQLite file DB (`dev.db` / `test.db`) with PostgreSQL-compatible column types
- **Auth & Validation**: `jsonwebtoken` (JWT), `bcrypt`, `zod`
- **API Docs**: OpenAPI 3.0.3 JSON (`/api/openapi.json`) + Swagger UI (`/api/docs`)
- **Testing & Coverage**: Vitest, Supertest, `@vitest/coverage-v8`
- **Tooling**: ESLint, Prettier, `tsx`

### Frontend (`/frontend`)

- **Framework & Styling**: React 19, TypeScript, Vite, Tailwind CSS v4
- **Routing & HTTP**: React Router v7, Axios (JWT request interceptor + `401` auto-logout response interceptor), Lucide Icons
- **Testing**: Vitest, React Testing Library, `@testing-library/user-event`, `jsdom`

---

## Architecture & Monorepo Layout

The backend follows a clean layered architecture with dependency injection so services are unit-testable with mocked repositories and clocks:

```text
HTTP Request
   │
   ▼
routes/         Express routers, JWT authenticate & requireRole('ADMIN') middleware
   │
   ▼
controllers/    Zod input validation & HTTP status mapping
   │
   ▼
services/       Business rules, Clock injection, repository interfaces
   │
   ▼
repositories/   Prisma ORM queries & atomic $transaction operations
   │
   ▼
SQLite (Prisma) Persistent file DB (Postgres-compatible schema)
```

Central error-handling middleware (`src/middleware/errorHandler.ts`) catches typed domain errors (`ValidationError` `400`, `UnauthorizedError` `401`, `ForbiddenError` `403`, `NotFoundError` `404`, `ConflictError` `409`), Zod errors, and malformed JSON bodies, returning a consistent JSON shape:

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "Event code \"JAZZ-2027\" is already in use"
  }
}
```

### Repository Structure

```text
event-ticket-booking-system/
├── backend/
│   ├── prisma/
│   │   ├── migrations/
│   │   ├── schema.prisma
│   │   └── seed.ts
│   ├── src/
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── docs/
│   │   ├── errors/
│   │   ├── middleware/
│   │   ├── repositories/
│   │   ├── routes/
│   │   ├── services/
│   │   ├── types/
│   │   ├── utils/
│   │   ├── validation/
│   │   ├── app.ts
│   │   └── server.ts
│   ├── tests/
│   │   ├── helpers/
│   │   ├── integration/
│   │   └── unit/
│   ├── .env.example
│   └── .env.test
├── frontend/
│   ├── src/
│   │   ├── api/
│   │   ├── components/
│   │   ├── context/
│   │   ├── pages/
│   │   ├── test/
│   │   ├── types/
│   │   └── utils/
│   └── .env.example
├── docs/
│   └── screenshots/
├── prompts/
│   └── README.md
└── README.md
```

---

## Environment Variables

### Backend (`backend/.env` — see `backend/.env.example`)

| Variable         | Description                                                 | Example                          |
| ---------------- | ----------------------------------------------------------- | -------------------------------- |
| `DATABASE_URL`   | Prisma SQLite file URL (relative to `prisma/schema.prisma`) | `"file:./dev.db"`                |
| `PORT`           | Express HTTP server port                                    | `4000`                           |
| `JWT_SECRET`     | Secret key used to sign and verify JWTs                     | `"replace-with-a-strong-secret"` |
| `JWT_EXPIRES_IN` | JWT expiration duration                                     | `"1d"`                           |
| `ADMIN_EMAIL`    | Admin email created/updated by `npm run seed`               | `"admin@example.com"`            |
| `ADMIN_PASSWORD` | Admin password hashed by `npm run seed`                     | `"AdminPassword123!"`            |
| `ADMIN_NAME`     | Optional display name for seeded admin                      | `"System Admin"`                 |
| `CORS_ORIGIN`    | Allowed frontend origin for CORS                            | `"http://localhost:5173"`        |

### Frontend (`frontend/.env` — see `frontend/.env.example`)

| Variable       | Description                       | Example                     |
| -------------- | --------------------------------- | --------------------------- |
| `VITE_API_URL` | Base URL for backend API requests | `http://localhost:4000/api` |

---

## Local Setup

### 1. Backend Setup

```bash
cd backend
npm install
cp .env.example .env
npx prisma generate
npx prisma migrate dev
npm run seed
npm run dev
```

_(On Windows PowerShell, use `Copy-Item .env.example .env` instead of `cp`.)_

Once running, the backend listens on `http://localhost:4000`:

- Health check: `GET http://localhost:4000/api/health`
- Swagger UI: `http://localhost:4000/api/docs`
- OpenAPI JSON: `http://localhost:4000/api/openapi.json`

### 2. Frontend Setup

Open a second terminal:

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

The frontend dev server runs on `http://localhost:5173`.

---

## How to Create the Admin

Public sign-up (`POST /api/auth/register` and the `/register` page) always creates a `USER` account and ignores any `role` field in the payload.

To create (or update) the admin user and populate 5 sample events across all categories (`concert`, `conference`, `sports`, `theatre`):

1. Configure `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optionally `ADMIN_NAME` in `backend/.env`.
2. Run:

```bash
cd backend
npm run seed
```

The seed script is idempotent—running it again updates the admin credentials and preserves existing sample events without duplicating rows.

---

## API Reference (Base Path: `/api`)

| Method   | Endpoint                    | Auth / Role   | Request Body / Query Params                                              | Success Response                   |
| -------- | --------------------------- | ------------- | ------------------------------------------------------------------------ | ---------------------------------- |
| `GET`    | `/api/health`               | Public        | —                                                                        | `200 { "status": "ok" }`           |
| `GET`    | `/api/openapi.json`         | Public        | —                                                                        | `200` OpenAPI 3.0.3 JSON           |
| `GET`    | `/api/docs`                 | Public        | —                                                                        | `200` Swagger UI HTML              |
| `POST`   | `/api/auth/register`        | Public        | `{ name, email, password }`                                              | `201 { token, user }`              |
| `POST`   | `/api/auth/login`           | Public        | `{ email, password }`                                                    | `200 { token, user }`              |
| `GET`    | `/api/events`               | JWT           | —                                                                        | `200 Event[]` (upcoming only, asc) |
| `GET`    | `/api/events/search`        | JWT           | `?name&venue&category&dateFrom&dateTo&minPrice&maxPrice`                 | `200 Event[]` (sorted asc)         |
| `POST`   | `/api/events`               | JWT + `ADMIN` | `{ code, name, venue, category, dateTime, ticketPrice, seatsAvailable }` | `201 Event`                        |
| `PUT`    | `/api/events/:id`           | JWT + `ADMIN` | Partial or full event fields                                             | `200 Event`                        |
| `DELETE` | `/api/events/:id`           | JWT + `ADMIN` | —                                                                        | `204` (`409` if bookings exist)    |
| `POST`   | `/api/events/:id/add-seats` | JWT + `ADMIN` | `{ seats }` (integer `>= 1`)                                             | `200 Event`                        |
| `POST`   | `/api/events/:id/book`      | JWT           | `{ tickets }` (integer `>= 1`)                                           | `201 Booking`                      |
| `GET`    | `/api/bookings/me`          | JWT           | —                                                                        | `200 BookingWithEvent[]`           |
| `POST`   | `/api/bookings/:id/cancel`  | JWT (owner)   | —                                                                        | `200 BookingWithEvent`             |

---

## Test & Quality Commands

### Backend (`/backend`)

```bash
npm test              # Run all unit & integration tests (isolated SQLite test.db)
npm run test:coverage # Run tests with @vitest/coverage-v8 report
npm run typecheck     # TypeScript check across src, tests, and prisma seed
npm run lint          # ESLint check
npm run format:check  # Prettier formatting check
npm run build         # Compile production build to dist/
```

### Frontend (`/frontend`)

```bash
npm test              # Run Vitest + React Testing Library tests
npm run test:coverage # Run frontend tests with coverage report
npm run typecheck     # TypeScript check across app and test files
npm run lint          # ESLint check
npm run format:check  # Prettier formatting check
npm run build         # Production Vite bundle build
```

---

## Test Report

### Backend Test & Coverage Output (`cd backend && npm run test:coverage`)

```text
> event-ticket-booking-backend@1.0.0 test:coverage
> vitest run --coverage


 RUN  v5.1.2 C:/Users/Raman Chourasiya/.gemini/antigravity/scratch/event-ticket-booking-system/backend
      Coverage enabled with v8

Environment variables loaded from .env
Prisma schema loaded from prisma\schema.prisma
Datasource "db": SQLite database "test.db" at "file:./test.db"

1 migration found in prisma/migrations


No pending migrations to apply.
 ✓ tests/integration/bookingAndSeats.test.ts (10 tests) 2556ms
   ✓ Booking & Add-Seats API (/api/events/:id/book & /add-seats) (10)
     ✓ POST /api/events/:id/book (6)
       ✓ returns 404 when event does not exist 313ms
       ✓ prevents overselling when parallel booking requests race for the last seats 569ms
 ✓ tests/integration/auth.test.ts (8 tests) 880ms
 ✓ tests/integration/eventsCrud.test.ts (11 tests) 1103ms
 ✓ tests/integration/bookingsMeAndCancel.test.ts (9 tests) 1562ms
 ✓ tests/integration/eventsSearch.test.ts (8 tests) 886ms
 ✓ tests/integration/seed.test.ts (3 tests) 443ms
 ✓ tests/integration/hardening.test.ts (5 tests) 232ms
 ✓ tests/unit/authMiddleware.test.ts (8 tests) 61ms
 ✓ tests/unit/utilsAndErrors.test.ts (4 tests) 33ms
 ✓ tests/unit/authService.test.ts (5 tests) 20ms
 ✓ tests/unit/eventService.test.ts (13 tests) 12ms
 ✓ tests/unit/bookingService.test.ts (6 tests) 8ms

 Test Files  12 passed (12)
      Tests  90 passed (90)
   Start at  17:26:45
   Duration  27.17s (import 46%, tests 46%, transform 4%, worker 4%, setup 1%)

 % Coverage report from v8
-------------------|---------|----------|---------|---------|-------------------
File               | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s
-------------------|---------|----------|---------|---------|-------------------
All files          |   98.28 |    91.77 |   99.03 |   98.27 |
 src               |     100 |      100 |     100 |     100 |
  app.ts           |     100 |      100 |     100 |     100 |
 src/config        |     100 |       50 |     100 |     100 |
  env.ts           |     100 |       50 |     100 |     100 | 14-17
  prisma.ts        |     100 |      100 |     100 |     100 |
 src/controllers   |     100 |      100 |     100 |     100 |
  ...Controller.ts |     100 |      100 |     100 |     100 |
  ...Controller.ts |     100 |      100 |     100 |     100 |
  ...Controller.ts |     100 |      100 |     100 |     100 |
 src/docs          |     100 |      100 |     100 |     100 |
  openApiSpec.ts   |     100 |      100 |     100 |     100 |
 src/errors        |     100 |      100 |     100 |     100 |
  AppError.ts      |     100 |      100 |     100 |     100 |
 src/middleware    |   97.72 |    93.33 |     100 |   97.67 |
  ...Middleware.ts |   96.42 |       95 |     100 |   96.42 | 34
  errorHandler.ts  |     100 |       90 |     100 |     100 | 53
 src/repositories  |   96.49 |    91.17 |   95.83 |   96.49 |
  ...Repository.ts |   96.87 |    93.75 |     100 |   96.87 | 171
  ...Repository.ts |     100 |    88.88 |     100 |     100 | 56-57
  ...Repository.ts |      75 |      100 |      75 |      75 | 34
 src/routes        |     100 |      100 |     100 |     100 |
  authRoutes.ts    |     100 |      100 |     100 |     100 |
  bookingRoutes.ts |     100 |      100 |     100 |     100 |
  docsRoutes.ts    |     100 |      100 |     100 |     100 |
  eventRoutes.ts   |     100 |      100 |     100 |     100 |
 src/services      |     100 |      100 |     100 |     100 |
  authService.ts   |     100 |      100 |     100 |     100 |
  ...ingService.ts |     100 |      100 |     100 |     100 |
  eventService.ts  |     100 |      100 |     100 |     100 |
 src/utils         |    97.5 |    92.85 |     100 |   97.43 |
  clock.ts         |     100 |      100 |     100 |     100 |
  ...ransaction.ts |   92.85 |    92.85 |     100 |    92.3 | 3
  requestParams.ts |     100 |      100 |     100 |     100 |
  seed.ts          |     100 |     87.5 |     100 |     100 | 87
 src/validation    |   92.59 |       90 |     100 |   92.59 |
  ...ingSchemas.ts |     100 |      100 |     100 |     100 |
  commonSchemas.ts |     100 |      100 |     100 |     100 |
  eventSchemas.ts  |      92 |       90 |     100 |      92 | 7,58
-------------------|---------|----------|---------|---------|-------------------
```

### Frontend Test Output (`cd frontend && npm test`)

```text
> event-ticket-booking-frontend@1.0.0 test
> vitest run


 RUN  v5.1.2 C:/Users/Raman Chourasiya/.gemini/antigravity/scratch/event-ticket-booking-system/frontend

 ✓ src/test/EventCard.test.tsx (3 tests) 574ms
 ✓ src/test/MyBookingsPage.test.tsx (2 tests) 531ms
 ✓ src/test/BookingModal.test.tsx (3 tests) 707ms
 ✓ src/test/EventsDashboardAndAuth.test.tsx (2 tests) 1476ms
 ✓ src/test/LoginPage.test.tsx (3 tests) 1562ms
 ✓ src/test/AdminPage.test.tsx (1 test) 1769ms

 Test Files  6 passed (6)
      Tests  14 passed (14)
   Start at  17:27:14
   Duration  9.83s (environment 48%, setup 18%, import 18%, tests 13%, transform 2%, worker 1%)
```

---

## Screenshots

Place captured application screenshots under `docs/screenshots/` and replace the placeholders below:

| Screen           | Description                                         | File                                             |
| ---------------- | --------------------------------------------------- | ------------------------------------------------ |
| Events Dashboard | Upcoming events grid with search and filter bar     | `docs/screenshots/events-dashboard.png` _(TODO)_ |
| Booking Modal    | Ticket stepper, live total price, and confirmation  | `docs/screenshots/booking-modal.png` _(TODO)_    |
| My Bookings      | Confirmed/cancelled booking cards and cancel dialog | `docs/screenshots/my-bookings.png` _(TODO)_      |
| Admin Panel      | Event CRUD table, create/edit modal, and add-seats  | `docs/screenshots/admin-panel.png` _(TODO)_      |

---

## My AI Usage

### AI tools used

- **Antigravity (Gemini)** — AI coding assistant used inside the Antigravity IDE/CLI workflow.
- **TODO**: Add any other AI tools, extensions, or assistants you used alongside Antigravity.

### How I used them

Based on this repository's git history (`9ced767`..`ff87ea9`):

- **Scaffolding & Configuration**: Initialized the monorepo layout (`/backend`, `/frontend`, `/prompts`), TypeScript configs, ESLint/Prettier setup, Prisma SQLite schema + initial migration, and Vitest test runners (`9ced767`).
- **TDD Test Generation (`test:` commits)**: Authored failing unit and integration test suites ahead of implementation for auth registration/login (`aab6ae0`), JWT & role middleware (`da5ea2a`), events CRUD & unique codes (`58e3dbf`), upcoming listing & search filters (`a55ce0d`), ticket booking + parallel oversell concurrency + `add-seats` (`4c07e5b`), my-bookings + cancellation races (`63695de`), database seeding (`1987cf2`), and error/OpenAPI hardening (`f991d55`).
- **Feature Implementation (`feat:` commits)**: Implemented layered Express routes/controllers/services/Prisma repositories, typed `AppError` handling, `Clock` injection, transactional SQLite retry/booking/cancellation flows, idempotent admin/event seed script, OpenAPI/Swagger endpoints, and the React + Tailwind frontend (`96117bd`).
- **Refactoring & Debugging (`refactor:` commits & verification fixes)**: Extracted shared helpers (`normalizeEmail`/`buildAuthResult`, `verifyAuthToken`, `ensureUniqueCode`, `runWithSqliteRetry`, `assertBookingCancellable`, Zod schemas, `docsRoutes`), resolved Express 5 `req.params` typing, TypeScript/Vite `ImportMeta.env` typing, ESLint fast-refresh warnings, and React Testing Library modal button query ambiguity.
- **Documentation Drafting**: Generated initial project documentation, API table, verbatim test/coverage outputs, and screenshot/`My AI Usage` placeholders (`ff87ea9`).

### My reflection

**What worked**
Antigravity was most useful for the repetitive and structural parts of the project. It scaffolded the monorepo, Prisma schema, TypeScript, ESLint/Prettier and Vitest setup quickly, so I could start on business rules early. Writing the failing `test:` commit first and then the `feat:` commit worked well because the tests acted as a clear specification for the AI. The layered design (routes, controllers, services, repositories) with an injected `Clock` and mockable repositories made the service layer easy to unit test without fake global timers. The AI was also quick at producing the React and Tailwind UI and the first versions of the component tests.

**What I had to fix or correct**
I reviewed the generated code instead of accepting it as-is. The areas that needed the most attention were:
- **Concurrency:** I made sure booking and cancellation use a database transaction with a conditional update (`seatsAvailable >= tickets`), and that a test fires parallel requests for the last seats. This is the part where a naive "read, check, write" would oversell.
- **Business rules:** I checked the edge cases against the assessment: ticket count of 0, negative, decimal or missing; seats unchanged after a rejected request; booking past events; double cancellation; and only the booking owner being able to cancel.
- **Design decisions:** I chose to block deleting an event that already has bookings (409) so booking records and price snapshots are preserved. Public registration always creates a `USER`, and the admin is created only through the seed script.
- **Tooling issues:** Several fixes came from debugging: Express 5 `req.params` typing, Vite `ImportMeta.env` typing, ESLint fast-refresh warnings, and an ambiguous button query in a React Testing Library modal test. I also fixed Windows/PowerShell differences in the setup steps.

**What I learned**
- Red-Green-Refactor is easier to keep when each commit has one purpose, and the git history becomes a readable story of the project.
- Race conditions need a real test and a database-level guard. Application-level checks alone are not enough.
- Storing prices as integer minor units and saving `totalPrice` on the booking avoids rounding problems and keeps old bookings unchanged when prices change.
- Dependency injection (repositories and a clock) makes time-dependent business rules testable and keeps services independent of Prisma.
- Controlling a scope with clear phases and an explicit "stop after each phase" gave better results than one very large prompt.

**How AI changed my workflow**
AI made me faster at boilerplate, test writing and UI work, so I could spend more time on design decisions, edge cases and review. Using Claude outside the IDE to write and refine prompts helped me give Antigravity clearer, phase-wise instructions. The trade-off is that AI output can look correct while hiding gaps, so I had to read the code, run the tests and coverage myself, and be ready to explain every part, especially authentication, transactions and cancellation logic. I treated AI as a pair-programmer whose work I must verify, not as a replacement for understanding the code.
