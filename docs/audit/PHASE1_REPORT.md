# Phase 1: Implementation Report

**Date:** 2026-12-21
**Base:** your 20 files + `phase0-hardening.diff`

**Labels:**
- ✅ **Verified:** run and checked in this sandbox.
- ⚠️ **Inferred / decision:** reasoned, or a decision I made by default.
- ❓ **Unverified:** depends on files I haven't seen.

---

## 0. TL;DR

Roadmap Phase 1 ke paanchon items implement aur test ho gaye hain:

| # | Item | Status |
|---|---|---|
| 1 | Uniform login error (status/message **aur** timing) | ✅ controller · ❓ authService (snippet S5, harness mein verified) |
| 2 | `totalSeats` (capacity) + `currency` | ✅ migration (legacy data par) · repository · API |
| 3 | Pagination (`/api/events`, `/search`) | ✅ (body abhi bhi array hai, totals headers mein) |
| 4 | `GET /api/events/:id` | ✅ controller · ❓ route (snippet S2) |
| 5 | Logout (server-side revoke) | ✅ middleware · service · route · migration |

**Deliverables** (`audit/patches/`):

| File | Kya hai |
|---|---|
| `phase1-features.diff` | 24 files, 1914 lines. 15 code/migration files + 9 test files (66 tests). Phase 0 ke **upar** `git apply` karein. |
| `phase1-missing-files.md` | Un files ke snippets jo share nahi hui: S1 `schema.prisma`, S2 eventRoutes, S3 eventService, S4 eventSchemas, S5 authService, S6 seed/fixtures, S7 frontend |
| `phase0-hardening.diff` | **Regenerated:** 1 test type error fix kiya (2 lines), detail §6 mein |

**Verification** ✅:

| Check | Result |
|---|---|
| Phase 1 test suite | **138/138** pass. Breakdown: Phase 0 ke 49 + 12 tests (regression), 66 naye shipped tests, 11 harness-only (e2e + timing). |
| Original + Phase 0 suite | 98/98 pass, unchanged |
| Mutation testing | 11 jaan-boojh kar daale gaye bugs, **11/11 pakde gaye** |
| Typecheck (`tsc`) | src **+ tests** dono, `@types/express` 4.17.25 aur 5.0.6 ke saath pass |
| ESLint (aapka config) | Clean |
| Migration | Asli `prisma migrate deploy` legacy data par chala. Koi drift nahi. |
| `git apply` | originals → Phase 0 → Phase 1 cleanly lagta hai. 35/35 files tested tree se byte-identical. Reverse-apply bhi clean. |

---

## 1. Maine kaun se decisions default se liye (⚠️ please confirm)

Aapne "karo" kaha tha, isliye neeche ke decisions maine khud liye. Har ek ko badalna aasaan hai, bas bataiye.

| Decision | Maine kya chuna | Kyun | Alternative |
|---|---|---|---|
| Pagination shape | **Headers:** `X-Total-Count`, `X-Page`, `X-Page-Size`, `X-Total-Pages` aur RFC 8288 `Link`. Body abhi bhi **plain array** hai. | Response shape same rehta hai, isliye frontend aur existing tests nahi tootte | Envelope `{ items, total, page, pageSize }`. Ye cleaner hai par breaking hai. |
| Default page size | **20** (max 100) | Response ka size bounded rehta hai | Bina params ke sab events lautana (opt-in pagination) |
| Currency | Sirf **`INR`** allowed hai, default bhi INR | Price filter/sort raw integers compare karte hain. Mixed currencies ke saath `minPrice` galat result dega. | `SUPPORTED_CURRENCIES` mein USD/EUR jaise 2-decimal currencies add karein, saath mein per-currency filter |
| PUT `seatsAvailable` | **400**, saath mein hint ki kya bhejna hai | Stale value concurrent bookings ko overwrite karti thi (F-08). Silent ignore karne se admin ko lagta ki save ho gaya. | Field ko chupchaap ignore karna |
| Capacity change | PUT `totalSeats` (absolute value, atomic) ya `add-seats` | Delta `seatsAvailable` par **write ke waqt** lagta hai, isliye beech mein hui bookings safe rehti hain | Ek `remove-seats` endpoint |
| Capacity cap | 1,000,000 seats/event. `ticketPrice` ≤ Int32. | Pehle Int32 overflow par 500 aata tha | Aap koi bhi limit set kar sakte hain |
| Logout | **Per-device:** sirf presented token revoke hota hai. DB mein uska SHA-256 hash rakha jaata hai, token ke `exp` tak. | authService ko token issuance badalne ki zaroorat nahi padti (sirf `jti` add karna hai) | `tokenVersion` se "logout all devices". Ye P5 mein refresh tokens ke saath behtar baithta hai. |
| `GET /:id` | Auth required (list jaisa hi), past events bhi lautata hai | Consistency, aur booking history ke links kaam karte rahein | Guest access (open question) |

---

## 2. Apply steps (order zaroori hai)

```bash
git apply audit/patches/phase0-hardening.diff      # agar abhi tak nahi lagaya
git apply audit/patches/phase1-features.diff
```

1. **Pehle `prisma/schema.prisma` update karein (S1).** ⚠️
   - Bina iske `prisma migrate dev` drift dekhega aur ek **nayi migration** banayega jo `totalSeats`, `currency` aur `RevokedToken` ko DROP kar degi.
2. Migrate aur generate karein:
   ```bash
   cp prisma/dev.db prisma/dev.db.bak          # backup (aapka DB path jo bhi ho)
   npx prisma migrate dev                      # 20261222000000_phase1_… apply hoga; nayi migration ka prompt NAHI aana chahiye
   npx prisma generate
   ```
   Production ke liye `npx prisma migrate deploy` use karein.
3. **S2 se S6 apply karein.** `npm run typecheck` khud bata dega kahan:
   - `eventController.ts` → eventService ke naye methods (S3).
   - Har `prisma.event.create()` jisme `totalSeats` nahi hai (S6).
4. Sab check karein:
   ```bash
   npm run typecheck && npm test && npm run lint
   ```
   `tests/phase1/` apni temp SQLite DB `prisma/migrations` se khud banata hai, isliye koi extra setup nahi chahiye. Agar migrations kahin aur hain to `TEST_MIGRATIONS_DIR` set karein.
5. Frontend snippets (S7) lagayein: logout, 401 interceptor, pager, `formatMoney`, aur admin form mein `totalSeats`.

---

## 3. API contract changes

| Endpoint | Change | Breaking? |
|---|---|---|
| `GET /api/events` | `?page=&pageSize=` aur pagination headers. Body array hi hai, par default **max 20 items**. | ⚠️ Haan, agar 20 se zyada upcoming events hain aur frontend mein pager nahi hai |
| `GET /api/events/search` | Upar jaisa hi. Filters aur page params alag-alag parse hote hain. | ⚠️ Upar jaisa hi |
| `GET /api/events/:id` | **Naya.** 200 / 404 / 401 | Nahi |
| `POST /api/events` | Optional `currency` (sirf INR). Caps: `seatsAvailable` ≤ 1M, `ticketPrice` ≤ Int32. | Nahi (sirf stricter validation) |
| `PUT /api/events/:id` | Naya `totalSeats`. `seatsAvailable` bhejne par **400**. Booked seats se kam capacity par **409**. | ⚠️ **Haan**, agar admin form `seatsAvailable` bhejta hai |
| `POST /api/events/:id/add-seats` | Dono counters badhte hain. Cap ke upar 400. | Nahi |
| `POST /api/auth/logout` | **Naya.** 204. Logout ke baad wahi token 401 deta hai. | Nahi |
| `POST /api/auth/login` | Har credential failure par ek hi 401: `Invalid email or password` | Sirf tab, agar frontend alag-alag messages par depend karta tha |
| Har Event response | `totalSeats` aur `currency` add hue. Booking ke event summary mein `currency`. | Nahi (additive) |
| Har authenticated request | Revoked token par 401 `Token has been revoked` | Nahi |

OpenAPI bhi update ho gaya hai (✅ diff mein):
- `Event` schema aur `UpdateEventRequest`. PUT ka missing `requestBody` (F-13 gap) ab fix hai.
- `GET /{id}`, logout, page params, response headers, aur naye 400/404/409 responses.

---

## 4. Feature details aur evidence

### 4.1 Uniform login error

- ✅ **Controller (shared file):**
  - `authService.login` se aane wala koi bhi 401 ya 404 **ek hi** 401 ban jaata hai, same body ke saath.
  - 400 / 409 / 500 jaise errors waise hi aage jaate hain, unhe "bad credentials" ke roop mein chhupaya nahi jaata.
  - Test: `"user not found"` aur `"wrong password"` ke responses **byte-identical** hain. Mutation M7 ne ise pakda.
- ❓ **Timing side channel (aapka authService):** aam pattern (`if (!user) throw`) bcrypt ko skip kar deta hai. Ye ✅ maine real `bcrypt@5.1.1` (cost 10, aapke lockfile wala version) se measure kiya (9 runs ka median):

  | Implementation | Unknown email | Galat password |
  |---|---|---|
  | Aam pattern | **0.06 ms** | **60.33 ms** (~1000× fark, registered emails pata chal jaate hain) |
  | `CredentialVerifier` | 60.66 ms | 60.43 ms (ratio 1.00) |

  - `CredentialVerifier` (✅ diff mein) unknown email par bhi ek dummy hash se compare karta hai. Dummy hash usi hasher aur usi cost se banta hai.
  - Malformed stored hash 401 deta hai, 500 nahi.
  - Isse wire karne ke liye snippet S5 dekhein.
- ⚠️ **Register ka 409** ("email already registered") abhi bhi account ka hona reveal karta hai.
  - Ye ek standard trade-off hai. Phase 0 ka rate limit ise slow karta hai.
  - Poora fix email-verification flow se hoga (baad ke phase mein).

### 4.2 `totalSeats` aur `currency`

**Migration** `20261222000000_phase1_capacity_currency_logout`:
- DDL Prisma ka apna generate kiya hua hai. Sirf ek step (Event copy) hand-edit hai, kyunki Prisma ka generated `INSERT` `totalSeats` ko chhod deta hai. Isse non-empty table par migration **fail** hoti.
- Backfill: `totalSeats = seatsAvailable + SUM(CONFIRMED tickets)`.
- ✅ Asli `prisma migrate deploy` legacy data par:

  | Event | Pehle available | CONFIRMED | CANCELLED | → `totalSeats` |
  |---|---|---|---|---|
  | JAZZ-01 | 7 | 3 | 4 (count nahi hue) | **10** |
  | ROCK-01 | 50 | 0 | n/a | **50** |
  | SOLD-01 | 0 | 5 | n/a | **5** |

  Uske baad:
  - `PRAGMA foreign_key_check` → `[]`.
  - 4/4 bookings abhi bhi apne event se jude hain, aur indexes dobara ban gaye.
  - `migrate status` → up to date.
  - Drift check → koi drift nahi.
- ⚠️ `totalSeats` jaan-boojh kar **bina default** ka hai. `@default(0)` hota to bhuli hui `create()` calls chupchaap invariant tod deti. Ab compiler har aisi jagah pakadta hai.
  - Saboot ✅: Phase 0 harness ka smoke-test fixture exactly isi wajah se fail hua tha, aur fix bhi wahi tha.

**Atomic capacity update** (`eventRepository.update` mein `totalSeats`):
- Ek hi `UPDATE` statement chalta hai. Capacity absolute value par set hoti hai, aur `seatsAvailable` usi delta se **write ke waqt ki value** par badhta hai.
- Guard: `seatsAvailable >= -delta`. Isse capacity booked seats se kam nahi ho sakti, aur aisa karne par 409 aata hai.
- Agar koi aur concurrently capacity badal raha ho to max 3 retries hote hain.
- ✅ F-08 scenario:
  - Admin ne 10/10 dekha, beech mein 3 seats bik gayi, phir admin ne capacity 13 ki.
  - Result: available **10** aur total 13.
  - Purane API mein (`seatsAvailable: 13`) teen biki hui seats dobara bik jaati.
- ✅ Concurrency test: 12 parallel bookings aur 4 parallel capacity changes.
  - Har case mein `totalSeats − seatsAvailable = CONFIRMED tickets` raha, aur seats kabhi negative nahi hui.
  - Rejections sirf 400 ya 409 the, koi 500 nahi.
  - Guard hata dene par (mutation M1) ye test fail hota hai.
- ✅ `add-seats` dono counters badhata hai (M2 ne pakda).
- ✅ Repository field-whitelist: galti se aaya `seatsAvailable` Prisma tak pahunchta hi nahi.

**Currency:**
- Har Event response mein aata hai, booking ke event summary mein bhi.
- Frontend `Intl.NumberFormat` se format kare (S7).

### 4.3 Pagination

- ✅ `page` default 1, `pageSize` default 20, max 100. Galat input (0, 1.5, `abc`, arrays, 101) par 400 aata hai, details ke saath.
- ✅ `count` aur `findMany` ek hi read transaction mein chalte hain, isliye total aur items same snapshot se aate hain.
- ✅ CORS `exposedHeaders` set hai, isliye browser cross-origin bhi `X-Total-Count` aur `Link` padh sakta hai (e2e test).
- ✅ Order `dateTime, id` hai, taaki same start time wale events pages par repeat ya skip na hon.
  - ⚠️ Honest note: pehli mutation run mein tie-breaker hata dene par bhi test pass hua (M4). Wajah: SQLite ties ko index order mein deterministic tareeke se lautata hai.
  - Maine contract assertion ("ties `id` se sorted hon") add kiya, aur ab M4 pakda jaata hai.
  - Postgres jaise DB par ye tie-breaker zaroori hai.

### 4.4 `GET /api/events/:id`

- ✅ Controller aur service (S3): unknown id par 404, aur past events bhi milte hain.
- ✅ Route order ka e2e test: `/search` abhi bhi search hi hai, use `id="search"` nahi maana jaata. Route `/search` ke **baad** register hona chahiye (S2).

### 4.5 Logout

- ✅ `POST /api/auth/logout` (204): presented token ka SHA-256 `RevokedToken` table mein jaata hai, `exp` tak. Raw token kabhi store nahi hota.
- ✅ `authenticate` middleware ka naya hook `isTokenRevoked`:
  - Ye `resolveUser` se **pehle** chalta hai.
  - **Fail closed** hai: revocation store mein error aaye to 500, request kabhi pass nahi hoti.
- ✅ Per-device behaviour:
  - Token A logout hua → A ko 401, B ko 200.
  - Dobara logout → 401. Naya login → kaam karta hai.
- ✅ **`jti` zaroori hai (S5).** Iske bina ek hi second mein hue do logins se **byte-identical** tokens bante hain, aur ek device ka logout doosre ko bhi logout kar deta hai. Mutation M11 ne ise prove kiya.
- ✅ Logout login rate limiter ke peeche **nahi** hai:
  - 25 logout requests ke baad bhi login ka budget poora tha (`RateLimit … r=19`).
  - Login brute-force protection waise hi kaam karta hai.
- ✅ Housekeeping: har logout par expired rows delete ho jaati hain, `expiresAt` index ke saath.
- ⚠️ Cost: har authenticated request par ek PK lookup aur badh gaya (Phase 0 ke `resolveUser` lookup ke alawa). SQLite par ye sub-ms hai.
- ❓ Frontend ko logout par token hamesha clear karna chahiye, server call fail ho tab bhi (S7).

---

## 5. Verification detail

### Test inventory

| Suite | Tests | Kahan |
|---|---|---|
| `phase1.pagination` | 16 | shipped |
| `phase1.eventRepository` (real SQLite) | 17 | shipped |
| `phase1.eventController` | 8 | shipped |
| `phase1.authController` | 6 | shipped |
| `phase1.authMiddleware` | 5 | shipped |
| `phase1.credentialVerifier` | 5 | shipped |
| `phase1.sessionService` (incl. real SQLite) | 5 | shipped |
| `phase1.migration` (legacy data → Phase 1) | 4 | shipped |
| Phase 0 `hardening.*` (Phase 1 code ke against regression) | 49 | shipped (Phase 0) |
| `phase0.createApp.smoke` + `phase0.db-races` | 12 | harness |
| `phase1.app.e2e` (pura `createApp()`) | 10 | harness |
| `phase1.login-timing` (real bcrypt) | 1 | harness |
| **Total** | **138/138** ✅ | |

### Mutation testing

Har fix ko jaan-boojh kar toda, aur dekha ki related test fail hota hai ya nahi.

| # | Mutation | Kisne pakda |
|---|---|---|
| M1 | Capacity guard hataya | 2 tests (concurrency invariant bhi) |
| M2 | add-seats sirf `seatsAvailable` badhaye | 1 test |
| M3 | Capacity update `seatsAvailable` overwrite kare (purana F-08 style) | 4 tests |
| M4 | Pagination tie-breaker hataya | Contract assertion add karne ke baad 1 test |
| M5 | `create` `totalSeats` 0 likhe | 9 tests |
| M6 | Unknown email par compare skip ho (timing oracle) | 2 tests |
| M7 | Login error normalisation hataya | 1 test |
| M8 | Revocation ignore ki | 2 tests |
| M9 | PUT `seatsAvailable` accept kiya | 1 test |
| M10 | Backfill CANCELLED bookings bhi gine | 2 tests |
| M11 | Stand-in authService bina `jti` ke | 1 e2e test |

### Baaki checks

- ✅ **Typecheck:**
  - Phase 1 (src + tests) aur Phase 0 (src + shipped tests), dono `@types/express` 4.17.25 aur 5.0.6 ke saath.
  - Negative control: Phase 1 code ko purane Prisma client ke against chalaya to fail hua. Isse confirm hota hai ki naya client sach mein use ho raha tha.
- ✅ **`git apply`:**
  - Fresh tree par originals → Phase 0 (16 files ✅) → Phase 1 (24 files ✅).
  - Final 35/35 files verified harness tree se byte-identical.
  - `git apply -R --check` (reverse) bhi clean.

---

## 6. Erratum: Phase 0

- **Kya hua:** Phase 0 mein maine typecheck sirf `src` ka kiya tha, tests ka nahi.
  - Shipped `tests/hardening/hardening.authController.test.ts:33` mein `vi.fn(async () => …)` untyped tha, isliye `mock.calls[0]?.[0]` par TS2493 aata tha.
  - Agar aapka `tsconfig.test.json` tests include karta hai (naam se lagta hai ❓), to `npm run typecheck` fail hota.
- **Fix:** `vi.fn(async (_input: unknown) => …)`, 2 lines.
  - `phase0-hardening.diff` regenerate kiya. Pichhle version se sirf yahi 2 lines alag hain.
  - Agar aap purana Phase 0 diff pehle hi laga chuke hain, to bas ye 2 lines badal dein. Phase 1 diff dono cases mein cleanly lagega, kyunki wo is file ko touch nahi karta.
- `@types/express` 5.0.6 wala pending check ab final code par ho gaya ✅. `AUDIT_REPORT.md` mein erratum note bhi add kar diya hai.

---

## 7. Jo abhi baaki hai (honest list)

- ❓ **Stand-ins:** real authService, eventService, eventRoutes, eventSchemas aur seed maine nahi dekhe. Snippets sirf stand-ins par verified hain. Ye files bhej dein to main exact diff bana dunga.
- ❓ **Frontend (S7)** run nahi kiya gaya. Files bhejenge to RTL tests ke saath bana dunga.
- ⚠️ **Search past events bhi lautata hai.** Product decision (§6 of audit), Phase 1 mein nahi chheda.
- ⚠️ **`hasBookings` CANCELLED bookings bhi ginta hai** (F-04), isliye sirf-cancelled bookings wala event delete nahi hota.
- ⚠️ **`GET /api/bookings/me` paginated nahi hai.** P2 ke liye candidate.
- ⚠️ **Abhi bhi open:** event code case-sensitivity (F-09), aur bina offset wale `dateTime` input ka accept hona (audit ki recommendation).
- ⚠️ **Revocation denylist DB mein rehti hai.** Single SQLite instance ke liye bilkul theek hai. Agar multiple instances alag-alag DBs ke saath chalein, to denylist share nahi hogi.

**Agla step:** Phase 2. Isme description/imageUrl, sort, max 10 tickets, `Idempotency-Key`, cancellation window, aur Event status (DRAFT/PUBLISHED/COMPLETED) aayenge.

---

## 8. Harness re-run

Dekhein `harness/README.md` → "Phase 1". Short version:

```bash
cd audit/harness
npx prisma generate --schema prisma-phase1/schema.prisma
NODE_OPTIONS="--require $PWD/scripts/node20-polyfill.cjs" npx vitest run -c vitest.phase1.config.ts   # 138
npx tsc -p tsconfig.phase1.tests.json && npx eslint phase1/src phase1/tests
```
