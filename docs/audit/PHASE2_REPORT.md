# Phase 2: Implementation Report

**Date:** 2026-12-21
**Base:** aapki 20 files + `phase0-hardening.diff` + `phase1-features.diff`

**Labels:**
- ✅ **Verified:** is sandbox mein run karke check kiya.
- ⚠️ **Inferred / decision:** reasoning se nikala, ya maine default se decision liya.
- ❓ **Unverified:** un files par depend karta hai jo maine nahi dekhi.

---

## 0. TL;DR

Roadmap Phase 2 ke chhe items implement aur test ho gaye hain:

| # | Item | Status |
|---|---|---|
| 1 | Event `description` + `imageUrl` | ✅ migration · repository · controller · OpenAPI. ❓ eventSchemas/eventService ke liye snippets S5/S3 (harness mein verified). |
| 2 | Sort (`?sort=`) | ✅ repository · controller · `Link` headers. ❓ eventService (S3). |
| 3 | Max 10 tickets per booking | ✅ repository (dono booking paths). ❓ bookingSchemas (S4). |
| 4 | `Idempotency-Key` (safe retry) | ✅ migration · repository (race-safe) · controller · CORS. ❓ bookingService (S2). |
| 5 | Cancellation window | ✅ repository · env var · `cancellableUntil`. ❓ bookingService (S2). |
| 6 | Event status DRAFT / PUBLISHED / COMPLETED | ✅ migration · rules · repository (race-safe) · controller. ❓ route/service/schema (S6/S3/S5). |

**Deliverables** (`audit/patches/`):

| File | Kya hai |
|---|---|
| `phase2-features.diff` | 25 files, 2710 lines: 12 code/migration files, 2 updated Phase 1 tests, aur 11 nayi test files (139 tests). Phase 0 + Phase 1 ke **upar** `git apply` karein. |
| `phase2-missing-files.md` | Un files ke snippets jo share nahi hui: S1 `schema.prisma`, S2 bookingService, S3 eventService, S4 bookingSchemas, S5 eventSchemas, S6 eventRoutes, S7 `.env.example`, S8 seed/fixtures, S9 frontend |

Phase 0 aur Phase 1 ke diffs **nahi** badle.

**Verification** ✅:

| Check | Result |
|---|---|
| Phase 2 test suite | **287/287** pass. Breakdown: 139 naye shipped tests, regression ke liye Phase 1 ke 66 + Phase 0 ke 49, harness ke 12 + 11, aur 10 naye e2e tests. |
| Purane suites | Original + Phase 0: 98/98. Phase 1: 138/138. Dono unchanged. |
| TDD | Code likhne se **pehle** 11 mein se 10 nayi test files fail hui (6 to import bhi nahi ho paayi). Uske baad code likha. |
| Mutation testing | 32 jaan-boojh kar daale gaye bugs, **32/32 pakde gaye** |
| Typecheck (`tsc`) | src **+ tests**, `@types/express` 4.17.25 aur 5.0.6 (aapke lockfile wala) dono ke saath, 0 errors |
| ESLint (aapka config) | Patched + Phase 1 + Phase 2 sab clean. Ek nayi test file mein 1 `prefer-const` mila tha, fix kar diya. |
| Migration | Koi drift nahi. Asli `prisma migrate deploy` ek Phase 1 DB par chala jisme data tha. |
| `git apply` | Fresh tree par originals → P0 → P1 → P2 cleanly lagta hai, bina whitespace warning ke. 25/25 files tested tree se byte-identical hain. Result ki **saari 51** src/test files bhi identical hain. Reverse-apply bhi clean. |

---

## 1. Maine kaun se decisions default se liye (⚠️ please confirm)

Aapne sirf "phase 2" kaha tha, isliye neeche ke decisions maine khud liye. Har ek constant `config/bookingRules.ts` ya
`config/eventRules.ts` mein hai, isliye badalna ek line ka kaam hai. Bas bataiye.

| Decision | Maine kya chuna | Kyun | Alternative |
|---|---|---|---|
| Ticket limit | **10 per booking** (per request) | Hoarding rokta hai. Ek hi atomic `UPDATE` rehta hai. | **Per user per event** 10. Isme transaction ke andar `SUM` query lagegi. ⚠️ Abhi ek user 10 + 10 alag-alag book kar sakta hai. |
| Cancellation window | Start se **24 ghante pehle** band. `CANCELLATION_CUTOFF_HOURS` se configurable (0–720). | Ticketing mein common rule hai. Reservations unpaid hain, isliye refund ka sawaal nahi. | 0 (purana rule: start tak), ya per-event cutoff column |
| Exact deadline par | **Band** (deadline exclusive) | Koi ambiguity nahi rehti | Deadline tak inclusive |
| Naye event ka default status | **PUBLISHED** | Purane admin forms aur clients bina badlav ke chalte rahenge | DRAFT default. Naye events ke liye safe hai, par existing admin flow ke liye breaking. |
| COMPLETED | Admin **manually** set karta hai, sirf start ke baad. Uske baad status final hai. | Stack mein cron/scheduler nahi hai | Automatic (dateTime se derive karna, ya scheduled job) |
| Unpublish (→ DRAFT) | Sirf jab **0 seats booked** hon | Jinke paas ticket hai unka event gayab nahi hona chahiye | Allow karke bookings auto-cancel karna |
| User ko DRAFT | `GET /:id` par **404**, jaise event hai hi nahi | Draft ke hone ki jaankari leak nahi hoti | 403 |
| User `?status=DRAFT` maange | **403** | Chupchaap alag result dene se behtar explicit error | Param ignore karna |
| `Idempotency-Key` | **Optional**, per user scoped, **24 h** TTL. Same key ke saath alag request → **422**. | IETF draft + Stripe convention. Purane clients waise hi chalte hain. | Key required karna (breaking) |
| Replay ka content | Booking ki **abhi ki** state (beech mein cancel hui to `CANCELLED`) + `Idempotent-Replayed: true` | Response bodies store nahi karni padti | Original 201 response ka snapshot |
| Sort values | 8: `dateTime`, `ticketPrice`, `name`, `createdAt`, har ek `-` (desc) ke saath bhi. Default `dateTime`. Har sort ke ties `id` se tootte hain. | Phase 1 ka order hi default hai, isliye kuch nahi badla | Multi-field sort, ya case-insensitive name sort (normalized column chahiye) |
| Image | Sirf **https URL**, max 2048 chars. Upload nahi. | Storage infra nahi chahiye. Server URL kabhi fetch nahi karta, isliye SSRF ka risk nahi. | Upload (S3/Cloudinary), baad ke phase mein |
| Description | Plain text, max 2000 chars. Khaali ya sirf spaces → `null`. | Sanitizer ki zaroorat nahi | Markdown (sanitize karna padega) |

---

## 2. Apply steps (order zaroori hai)

```bash
git apply audit/patches/phase0-hardening.diff     # agar abhi tak nahi lagaya
git apply audit/patches/phase1-features.diff      # agar abhi tak nahi lagaya
git apply audit/patches/phase2-features.diff
```

1. **Pehle `prisma/schema.prisma` update karein (S1).** ⚠️
   - Bina iske `prisma migrate dev` drift dekhega aur ek **nayi migration** banayega jo naye columns aur
     `IdempotencyKey` table ko DROP kar degi.
2. Migrate aur generate karein:
   ```bash
   cp prisma/dev.db prisma/dev.db.bak          # backup (aapka DB path jo bhi ho)
   npx prisma migrate dev                      # 20261223000000_phase2_… apply hoga; nayi migration ka prompt NAHI aana chahiye
   npx prisma generate
   ```
   Production ke liye `npx prisma migrate deploy` use karein.
3. **S2 se S6 apply karein.** `npm run typecheck` khud S2/S3 ki jagahein bata dega:
   - `app.ts` ka `new BookingService(..., { cancellationCutoffMs })`
   - `bookingController` ka `bookTicketsIdempotent`
   - `eventController` ke naye service calls
4. **S7:** `.env.example` mein `CANCELLATION_CUTOFF_HOURS=24` jodein.
5. Sab check karein:
   ```bash
   npm run typecheck && npm test && npm run lint
   ```
   `tests/phase2/` Phase 1 wala temp-DB helper use karta hai, isliye koi extra setup nahi chahiye.
6. **S6 ka curl check** chalayein (snippet mein diya hai). Route ke liye koi automatic test nahi hai ❓.
7. Frontend snippets (S9) lagayein: Idempotency-Key, sort, status badges, `cancellableUntil`, admin status actions.

---

## 3. API contract changes

| Endpoint | Change | Breaking? |
|---|---|---|
| `GET /api/events` | `?sort=` aur `?status=` (status filter sirf admin ke liye). **Users ko sirf PUBLISHED** dikhte hain. | Existing data ke liye nahi, kyunki migration ke baad sab PUBLISHED hain. ⚠️ Admin ki default list mein ab drafts bhi aate hain. |
| `GET /api/events/search` | Upar jaisa hi | Upar jaisa hi |
| `GET /api/events/:id` | User ke liye DRAFT → 404 | Nahi |
| `POST /api/events` | Optional `description`, `imageUrl`, `status` (DRAFT/PUBLISHED, default PUBLISHED) | Nahi |
| `PUT /api/events/:id` | `description`/`imageUrl` (`null` bhejne se field clear hoti hai). `status` bhejne par **400**. | ⚠️ Sirf tab, agar koi client `status` bhejta tha |
| `PUT /api/events/:id/status` | **Naya** (admin only): 200 / 400 / 404 / 409 | Nahi |
| `POST /api/events/:id/book` | `tickets` ≤ 10 (warna 400). Optional `Idempotency-Key` (malformed par 400, mismatch par 422). DRAFT → 404, COMPLETED → 400. Replay par header. | ⚠️ **Haan**, agar koi ek baar mein 10 se zyada book karta tha |
| `GET /api/bookings/me` | `cancellableUntil` add hua. Event summary mein `imageUrl` aur `status`. | Nahi (additive) |
| `POST /api/bookings/:id/cancel` | Start se 24 h pehle band. 400 message mein deadline hoti hai. | ⚠️ **Haan, behaviour change:** pehle start tak cancel ho sakta tha |
| Har Event response | `description`, `imageUrl`, `status` add hue | Nahi (additive) |
| CORS | Preflight `Idempotency-Key` allow karta hai. `Idempotent-Replayed` exposed hai. | Nahi |

OpenAPI bhi update ho gaya hai (✅ diff mein, `phase2.openApiSpec` tests ke saath):
- Naye params, fields aur responses: `sort`/`status`, `UpdateEventStatusRequest`, `Idempotency-Key`, `Idempotent-Replayed`, 403/409/422, aur 10-ticket `maximum`.
- Allowed values usi constants se aate hain jo code use karta hai, isliye docs aur code alag nahi ho sakte.

---

## 4. Feature details aur evidence

### 4.1 `description` aur `imageUrl`

- ✅ **description:**
  - Trim hota hai, aur khaali ya sirf spaces wala value `null` ban jaata hai (M24 ne pakda).
  - 2000 chars allowed hain, 2001 reject.
- ✅ **imageUrl:**
  - Sirf absolute `https://` URL. `http:` (mixed content), `javascript:` aur `data:` reject hote hain (M23 ne pakda).
  - Exactly 2048 chars allowed hain.
  - `null` field clear karta hai.
- ⚠️ `URL.canParse` ki jagah `new URL` try/catch mein use kiya, kyunki aapka production Node version pata nahi hai.
- ✅ **Repository:**
  - Create par default `null` aata hai.
  - Update par `null` clear karta hai, aur `undefined` bheji gayi field ko chhod deta hai (M30).
  - Field-whitelist ki wajah se `status` is raaste se kabhi nahi likha jaata.
- ✅ Booking list ke event summary mein `imageUrl` aur `status` aate hain, poster aur badge ke liye.
- ⚠️ **XSS:** description plain text hai. Frontend use text ki tarah render kare, kabhi `dangerouslySetInnerHTML` se nahi (S9).

### 4.2 Sort

- ✅ 8 values hain. Default `dateTime` hai, jo **bilkul** Phase 1 wala order hai (test).
- ✅ Har sort ke ties `id` (ascending) se tootte hain, taaki pages par events repeat ya skip na hon. Tie-breaker hatane
  (M13) ya ulta karne (M12) par tests fail hote hain.
- ✅ Galat ya do baar diya gaya `sort` → 400, saath mein allowed values ki list.
- ✅ Pagination ke `Link` headers `sort` ko saath rakhte hain (controller test aur e2e).
- ✅ `sort`/`status` search-filter schema tak pahunchte hi nahi. Isse aapka schema agar `.strict()` hai, tab bhi kuch nahi tootega.
- ⚠️ `name` sort DB collation use karta hai. SQLite mein ye case-sensitive hai (`'Z' < 'a'`).
- ✅ Honest note: pehle version ka sort fixture flaky tha. Random UUIDs ki wajah se kabhi do orders same nikal aate the.
  - Fix: fixed ids, jo tied pairs mein insertion ke **ulte** order mein assign hain.
  - Uske baad 3 runs lagaataar green rahe.

### 4.3 Max 10 tickets

- ✅ Repository **dono** booking paths par check karta hai, DB chhoone se pehle. 10 allowed hai, 11 → 400.
  - Off-by-one mutation (M2) pakda gaya.
- ❓ Schema level (S4). Uska signal `phase2.bookingController` test hai.
- ⚠️ Int32 overflow guard (Phase 0) ab bhi zaroori hai. 10 tickets × bahut mehenga ticket abhi bhi Int32 cross kar sakta hai.
  - Harness ka overflow test ab 10 × 300,000,000 paise use karta hai.

### 4.4 `Idempotency-Key`

- ✅ **Format:**
  - Optional hai. Trim hota hai, aur IETF draft wala quoted `"…"` form bhi chalta hai.
  - 1–255 chars, sirf `A-Za-z0-9_.:-`. Iske bahar → 400 (M21).
  - Ye body se **pehle** check hota hai, isliye galat key se kabhi booking nahi hoti.
- ✅ **Per user scoped:** doosre user ki same key ek alag booking hai.
- ✅ **"Same request" ka matlab:** `{ eventId, tickets }` ka SHA-256.
  - Same key ke saath alag request → **422 `IDEMPOTENCY_KEY_MISMATCH`**, event lookup se pehle (M4, M22).
- ✅ **Atomic:**
  - Key row **usi transaction** mein likhi jaati hai jisme booking hoti hai.
  - Fail hua attempt koi key store nahi karta. Seats add hone ke baad wahi key normal booking karti hai (M3).
- ✅ **Race:** ek hi key ke saath **5 parallel requests → exactly 1 booking**, aur har response mein wahi booking (repository test).
  - HTTP par bhi 3 parallel requests ka e2e test pass hai.
  - Mechanism: `(userId, key)` primary key P2002 deta hai → transaction rollback hota hai (seat decrement bhi wapas) → winner ki booking replay hoti hai (M5).
- ✅ **TTL 24 h:**
  - Expired key bhool di jaati hai, aur wahi key dobara book karti hai (M6, M7).
  - Har nayi idempotent booking ke baad saari expired keys delete hoti hain (M8).
- ✅ **Replay:**
  - 201 ke saath `Idempotent-Replayed: true` aata hai (M20).
  - Header CORS mein exposed hai (M26).
  - Preflight `Idempotency-Key` allow karta hai (e2e). Ye aapke lockfile ke `cors` 2.8.6 ke saath verified hai.
- ✅ **Header ke bina:** purana path bilkul waisa hi chalta hai (controller test).
- ⚠️ Agar aap kabhi `cors({ allowedHeaders })` explicitly set karein, to usme `Idempotency-Key` zaroor jodiyega.

### 4.5 Cancellation window

- ✅ **Rule:** cancel tabhi hota hai jab `now < start − cutoff`. Exact deadline par band hai (M9).
- ✅ **Config:**
  - Default 24 h. `CANCELLATION_CUTOFF_HOURS` 0–720 ka whole number hona chahiye.
  - Khaali → 24. Galat value (`-1`, `1.5`, `abc`, `721`, `24h`) par server start hi nahi hota (M25).
  - `0` = purana rule (test).
- ✅ **Purane checks pehle chalte hain:** 404, 403, 409 (already cancelled) aur "event started" wala 400, apne purane messages ke saath.
  - Uske baad window check hota hai: 400 `…until 24 hours before the event starts (deadline <ISO>)`.
- ✅ **E2e test (`CANCELLATION_CUTOFF_HOURS=48`):**
  - Event 30 h door → 400 "until 48 hours".
  - Event 72 h door → 200, aur seats wapas aa gayi.
  - `cancellableUntil` = start − 48 h.
- ✅ `/bookings/me` mein `cancellableUntil` aata hai. CONFIRMED ke alawa har booking ke liye ye `null` hai (M27).
- ⚠️ **Deploy ke turant baad:** jin events mein 24 h se kam bache hain, unki bookings cancel nahi ho payengi. Users ko
  bata dein, ya shuru mein `CANCELLATION_CUTOFF_HOURS=0` rakhein.
- ⚠️ F-12 (cancel par 403 vs 404 leak) abhi bhi open hai. Is phase mein nahi chheda.

### 4.6 Event status

| Transition | Rule | Error |
|---|---|---|
| Same status dobara | No-op, koi write nahi | n/a |
| COMPLETED → kuch bhi | Kabhi nahi (final) | 409 (M18) |
| → PUBLISHED | Sirf start se pehle | 400 (M15) |
| → DRAFT | Sirf 0 booked seats par | 409 `…while 2 seats are booked` (M32) |
| → COMPLETED | Sirf PUBLISHED se, aur sirf start ke baad | 409 / 400 |

- ✅ **Migration:** existing events → PUBLISHED. Filtered lists ke liye naya `(status, dateTime)` index.
- ✅ **Create:** DRAFT ya PUBLISHED (default PUBLISHED). Repository status sach mein store karta hai (M29).
  COMPLETED ke saath create → 400 (schema aur controller tests).
- ✅ Status sirf `PUT /:id/status` se badalta hai. `PUT /:id` mein `status` → 400 (M19).
- ✅ **Race-safe:** status write ek compare-and-set hai. Ye `{status, dateTime, seatsAvailable, totalSeats}` par hota
  hai, max 3 attempts, phir 409.
  - Test: read aur write ke beech booking aa jaaye to unpublish fail hota hai. Booked seats wala event kabhi DRAFT
    nahi banta (M14).
- ✅ **Booking:** atomic `UPDATE` ki condition mein ab `status: 'PUBLISHED'` bhi hai (M1).
  - DRAFT → 404, jaise event hai hi nahi (M31). COMPLETED → 400 "not open for booking".
- ✅ **Visibility:**
  - User lists mein sirf PUBLISHED aate hain (M16). User `?status=DRAFT` maange to 403.
  - Admin ko sab dikhta hai, ya jo status wo filter kare (M11).
  - User DRAFT ko `GET /:id` se nahi khol sakta (M17). COMPLETED khol sakta hai, booking history ke liye.
- ✅ **E2e:** draft users se chhupa hai → publish → book → unpublish par 409. COMPLETED sirf start ke baad lagta hai
  (test clock aage karke), aur uske baad booking aur re-publish dono refuse hote hain.

---

## 5. Verification detail

### Test inventory

| Suite | Tests | Kahan |
|---|---|---|
| `phase2.eventRepository` (real SQLite) | 24 | shipped |
| `phase2.rules` | 22 | shipped |
| `phase2.bookingRepository` (real SQLite) | 20 | shipped |
| `phase2.eventFieldSchemas` | 19 | shipped |
| `phase2.eventController` | 14 | shipped |
| `phase2.idempotency` | 12 | shipped |
| `phase2.env` | 9 | shipped |
| `phase2.bookingController` | 6 | shipped |
| `phase2.migration` (Phase 1 data → Phase 2) | 5 | shipped |
| `phase2.openApiSpec` | 5 | shipped |
| `phase2.bookingService` (snippet S2) | 3 | shipped |
| Phase 1 `phase1.*` (2 files updated, §6) | 66 | shipped (Phase 1) |
| Phase 0 `hardening.*` | 49 | shipped (Phase 0) |
| `phase0.createApp.smoke` + `phase0.db-races` | 12 | harness |
| `phase1.app.e2e` + `phase1.login-timing` | 11 | harness |
| `phase2.app.e2e` (pura `createApp()`) | 10 | harness |
| **Total** | **287/287** ✅ | |

- ✅ **TDD:** 139 shipped tests code se pehle likhe gaye aur RED confirm kiya.
- ⚠️ `phase2.app.e2e` implementation ke **baad** likha gaya. Ye verification test hai, TDD wala nahi.

### Mutation testing (32/32 ✅)

Har guard ko ek-ek karke toda, Phase 2 tests chalaye, aur file restore ki (`harness/scripts/mutate-phase2.py`).

| # | File | Mutation | Failing tests |
|---|---|---|---|
| M1 | `bookingRepository` | Booking guard status ignore kare | 3 |
| M2 | `bookingRepository` | Cap off-by-one (11 allowed) | 1 |
| M3 | `bookingRepository` | Key kabhi store na ho | 9 |
| M4 | `bookingRepository` | Payload mismatch check hataya | 3 |
| M5 | `bookingRepository` | P2002 race ke baad replay nahi | 2 |
| M6 | `bookingRepository` | Keys kabhi expire na hon | 1 |
| M7 | `bookingRepository` | Expired row replace na ho | 1 |
| M8 | `bookingRepository` | Housekeeping hataya | 1 |
| M9 | `bookingRepository` | Deadline boundary (`>=` → `>`) | 1 |
| M10 | `bookingRepository` | Repository default cutoff 0 | 2 |
| M11 | `eventRepository` | Status filter ignore | 2 |
| M12 | `eventRepository` | Tie-breaker ulta | 3 |
| M13 | `eventRepository` | Tie-breaker hataya | 2 |
| M14 | `eventRepository` | Unpublish CAS seats ignore kare | 1 |
| M15 | `eventRules` | Publish boundary | 1 |
| M16 | `eventRules` | Users ko har status dikhe | 3 |
| M17 | `eventRules` | Users drafts khol sakein | 3 |
| M18 | `eventRules` | COMPLETED final nahi | 4 |
| M19 | `eventController` | PUT `status` accept kare | 1 |
| M20 | `bookingController` | Replay header nahi | 2 |
| M21 | `idempotency` | Key mein spaces/commas allowed | 2 |
| M22 | `idempotency` | Fingerprint tickets ignore kare | 3 |
| M23 | `eventFieldSchemas` | imageUrl koi bhi scheme | 4 |
| M24 | `eventFieldSchemas` | Blank description rakhi jaaye | 1 |
| M25 | `env` | Cutoff ki max limit nahi | 1 |
| M26 | `app` | Replay header CORS-exposed nahi | 1 |
| M27 | `bookingService` (S2) | Cancelled booking ko bhi `cancellableUntil` | 1 |
| M28 | `bookingService` (S2) | TTL 1 minute | 1 |
| M29 | `eventRepository` | Create `status` chhod de | 5 |
| M30 | `eventRepository` | Update `description` chhod de | 1 |
| M31 | `bookingRepository` | Draft booking par 404 ki jagah 400 | 2 |
| M32 | `eventRules` | Bookings ke saath unpublish | 4 |

### Baaki checks

- ✅ **Typecheck:** Phase 2 src + tests, `@types/express` 4.17.25 aur 5.0.6 dono par 0 errors (`harness/scripts/typecheck-express-types.sh`).
- ✅ **Migration:**
  - Drift check → "No difference detected".
  - Asli `prisma migrate deploy` (Phase 1 DB with data → Phase 2):
    - Event `PUBLISHED` bana, description aur imageUrl NULL rahe.
    - Seats aur booking unchanged rahe, aur 4/4 migrations recorded hain.
    - `foreign_key_check` khaali aaya, `integrity_check` → `ok`.
- ✅ **`git apply`:**
  - Fresh tree par originals (20) → P0 → P1 → P2 cleanly lagta hai.
  - Diff ki 25/25 files tested tree se identical hain, aur applied tree ki saari 51 src/test files bhi.
  - `git apply -R --check` (reverse) bhi clean.
- ✅ Shipped files `types/domain` se jo symbols lete hain (`Role`, `Clock`, `EventCategory`), wo aapki apni files pehle se import karti hain.

---

## 6. Pichhle deliverables par asar

- **2 shipped Phase 1 tests badle** (diff mein):
  - `phase1.migration.test.ts`: ye test Phase 1 migration par ruk jaata tha. Naya Prisma client har column select
    karta hai, isliye error aata tha: "column `main.Event.description` does not exist". Ab ye baad ki saari
    migrations bhi lagata hai.
  - `phase1.eventController.test.ts`: service calls mein ab ek `options` argument hai. Mocks typed hain aur
    assertions mein `expect.anything()` hai.
- **Harness-only:** `phase0.db-races` ka overflow case 10 se zyada tickets use karta tha. Ab wo 10 × mehenga ticket hai.
- **Migration file:** Prisma ke output ke end mein ek khaali line thi. Use hataya, taaki `git apply` whitespace warning
  na de. SQL bilkul unchanged hai.

---

## 7. Jo abhi baaki hai (honest list)

- ❓ **Stand-ins:** bookingService, eventService, eventRoutes aur event/bookingSchemas maine nahi dekhe. Snippets sirf
  stand-ins par verified hain. Ye files bhej dein to main exact diff bana dunga.
- ❓ **S6 route aur S3 ki field-copying** ke liye koi shipped test nahi hai. Snippets mein manual checks diye hain.
- ❓ **Frontend (S9)** run nahi kiya gaya.
- ⚠️ **F-07:** parallel-request guarantee `connection_limit=1` ke saath verified hai. Default pool par SQLite contention
  Phase 0 ke retry se handle hota hai, par Phase 2 mein ise dobara measure nahi kiya.
- ⚠️ **zod 4 upgrade** (F-02 ka residual): `eventFieldSchemas.ts` ka `z.enum(…, { errorMap })` zod 4 mein `{ error }`
  banega. Tests ise pakad lenge.
- ⚠️ **Status ek `String` hai** aur uspar CHECK constraint nahi hai (`Booking.status` jaisa hi). Audit ka open item.
- ⚠️ **COMPLETED manual hai.** Koi job events ko apne aap complete nahi karti.
- ⚠️ **Search past events bhi lautata hai.** Users ke liye ab sirf PUBLISHED, baaki unchanged.
- ⚠️ **`GET /api/bookings/me` abhi bhi paginated nahi hai.**
- ⚠️ **Idempotency table** har keyed booking ke saath badhti hai. Har nayi idempotent booking par purge hota hai, isliye
  ye lagbhag 1 din ke traffic tak hi bounded rehti hai.

**Agla step:** Phase 3, "The Marquee" UI. Isme S9 ke frontend changes bhi RTL tests ke saath aa jayenge.

---

## 8. Harness re-run

Dekhein `harness/README.md` → "Phase 2". Short version:

```bash
cd audit/harness
npx prisma generate --schema prisma-phase2/schema.prisma < /dev/null
NODE_OPTIONS="--require $PWD/scripts/node20-polyfill.cjs" npx vitest run -c vitest.phase2.config.ts   # 287
npx tsc -p tsconfig.phase2.tests.json && npx eslint phase2/src phase2/tests
python3 scripts/mutate-phase2.py                                                                     # 32/32
```
