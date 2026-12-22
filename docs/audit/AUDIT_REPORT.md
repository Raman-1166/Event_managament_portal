# 🔍 Code Audit Report: Event Ticket Booking System (backend)

> **Tareekh:** 21 Dec 2026
> **Scope:** aapki upload ki hui 20 backend files.
> **Tareeka:** static review + ek executable harness (aapka exact lockfile, aapka code, real SQLite, real Chromium).
> **Aapki koi bhi file modify nahi hui hai.** Saara kaam `audit/` folder mein hai:
>
> | File | Kya hai |
> |---|---|
> | `audit/AUDIT_REPORT.md` | Ye report |
> | `audit/patches/phase0-hardening.diff` | Apply karne layak patch (16 files) |
> | `audit/patches/package.phase0.json` | Dependency changes ke baad ka `package.json` (reference ke liye) |
> | `audit/harness/` | Saara evidence (tests, probes). Re-run steps `audit/harness/README.md` mein |

## Labels

| Label | Matlab |
|---|---|
| ✅ **Verified** | Code chala kar prove kiya (test, probe ya browser se) |
| ⚠️ **Inferred** | Strong evidence hai, lekin poora proof nahi. Aksar kisi missing file par depend karta hai |
| ❓ **Unverified risk** | Missing files ki wajah se check nahi ho saka. **Ye recommendation hai, confirmed bug nahi** |

---

## 0. TL;DR

- **Booking engine ka core solid hai ✅.**
  - 20 parallel requests aur sirf 5 seats → exactly 5 bookings bani, seats 0 par ruki, kabhi negative nahi hui.
  - Cancel seats sirf ek hi baar wapas karta hai.
  - Price snapshot booking ke same transaction mein liya jaata hai.
- **Sabse serious issue 🔴 ✅:** agar `JWT_SECRET` set nahi hai to code public fallback `'dev-secret-change-me'` use karta hai, `NODE_ENV=production` mein bhi. Is string se sign kiya hua ADMIN token admin route par **200** deta hai.
- **Dependencies 🔴 ✅:** `npm audit` mein 10 vulnerabilities hain (1 critical, 7 high, 2 moderate). Verified fix (`bcrypt@6` + 2 `overrides`) ke baad sirf **1** bachti hai (zod), jo mitigated hai.
- **Ready patch:** `audit/patches/phase0-hardening.diff`, 16 files (10 code/migration + 6 test files).
  - Aapki original files par `git apply` cleanly lagta hai, aur result tested tree se byte-identical hai.
  - **98/98 tests pass** karte hain.
  - Typecheck `@types/express` 4 **aur** 5 dono ke saath pass hota hai.
  - Aapke ESLint config ke saath lint clean hai.
  - Swagger page real Chromium mein render hota hai (verified).

> **Erratum (Phase 1 turn, 2026-12-21):** typecheck sirf `src` ka hua tha, tests ka nahi. Shipped test
> `tests/hardening/hardening.authController.test.ts` (line 33) mein ek TS2493 type error tha, jo `npm run typecheck`
> fail kar deta agar `tsconfig.test.json` tests ko include karta hai. Fix 2 lines ka hai (`vi.fn(async (_input: unknown) => …)`),
> aur `phase0-hardening.diff` regenerate kar diya gaya hai. Ab src + tests dono `@types/express` 4.17.25 **aur** 5.0.6 ke
> saath pass hote hain (5.0.6 final `security.ts` ke saath ab dobara verify kiya). Detail: `PHASE1_REPORT.md` §6.

### Findings ek nazar mein

| ID | Severity | Label | Issue | Patch mein? |
|---|---|---|---|---|
| F-01 | 🔴 High | ✅ | JWT secret ka public fallback → forged ADMIN token | ✅ Fixed |
| F-02 | 🔴 High | ✅ | npm audit: 1 critical + 7 high + 2 moderate | ✅ Fix verified (package.json) |
| F-03 | 🟠 Medium | ✅ | errorHandler: 409/404/413/415 wale cases bina log ke 500 bante hain | ✅ Fixed |
| F-04 | 🟠 Medium | ✅ | Races mein data safe rehta hai, lekin haarne wale request ko 500 milta hai | ✅ Fixed |
| F-05 | 🟠 Medium | ✅ | `/api/auth` par rate limit nahi, security headers nahi | ✅ Fixed |
| F-06 | 🟠 Medium | ✅ | `JWT_EXPIRES_IN="3600"` ka matlab 3.6 second ka token | ✅ Fixed |
| F-07 | 🟠 Medium | ⚠️ | SQLite + Prisma default pool: concurrent bookings ~5 second ke steps mein atakti hain | Config (1 line) |
| F-08 | 🟠 Medium | ✅⚠️ | PUT `seatsAvailable` lost update → capacity 10 se 13 | Snippet (product decision) |
| F-09 | 🟡 Low-Med | ✅ | Email aur event code case-sensitive; password 6 chars, 72-byte truncation | ✅ Email + password fixed, code ke liye snippet |
| F-10 | 🟡 Low | ✅ | JWT: HS512 accept hota hai, deleted/demoted user ka token valid rehta hai, `bearer` → 401 | ✅ Fixed |
| F-11 | 🟡 Low | ✅ | Int32 overflow → 500; repository negative tickets accept karti hai | ✅ Fixed |
| F-12 | 🔵 Low | ⚠️ | Cancel par 403 vs 404 se pata chalta hai ki booking exist karti hai | Snippet |
| F-13 | 🔵 Info | ✅ | OpenAPI, Swagger aur tooling hygiene (10 items) | Zyaadatar fixed |

---

## 1. Verification kaise kiya (aur iski limits)

**Harness (`audit/harness/`):**
- Aapke exact `package-lock.json` se `npm ci` chalaya: 369 packages, bilkul wahi versions.
- `schema.prisma` missing tha, isliye use `migration.sql` se reconstruct kiya. `prisma migrate diff` ka output aapke `migration.sql` se **identical** hai ✅.
- Aapki 17 source files real folders mein rakhi gayi hain (`original/src/...`), bina kisi badlav ke.
- **Stand-ins:** jo files share nahi hui (list §5 mein hai), unki jagah maine minimal files likhi. Har ek par `⚠️ STAND-IN` header hai. Jo finding kisi stand-in ke behaviour par depend karti hai, use ⚠️ ya ❓ mark kiya hai.

| Suite | Kya check karta hai | Result |
|---|---|---|
| `original/tests/characterization/` (8 files) | Aapke code ka *current* behaviour, bugs samet | **37/37** ✅ |
| `patched/tests/unit/` (6 files) | Fixes. Sirf aapki files aur patch par depend karte hain. Patch mein `backend/tests/hardening/` ke roop mein shamil hain | **49/49** ✅ |
| `patched/tests/harness/` (2 files) | Real DB races aur poore `createApp()` ka smoke test. Stand-ins use karte hain, isliye patch mein nahi | **12/12** ✅ |

**Extra checks:**
- **Swagger + CSP:** real Chromium 153 (Playwright) mein control vs patched compare kiya.
- **Dependency what-ifs:** har upgrade combination par `npm audit` chalaya.
- **Prisma CLI ke saath overrides:** `validate`, `generate`, `migrate dev`, `migrate deploy`, `migrate status` aur `migrate diff` chalaye.
- **bcrypt upgrade:** real bcrypt 5.1.1 ka hash bcrypt 6.0.0 se verify kiya.

**Limits (honestly):**
- Sandbox mein Node 20.20.2 hai. Aapka `@types/node ^22` dikhata hai ki aap shayad Node 22 chalate ho.
  - Vitest 5 ka reporter Node 20 par `Map.groupBy` ki wajah se crash karta hai, isliye harness mein ek polyfill hai. Node 22 par iski zaroorat nahi.
- Harness mein bcrypt ka native binding build nahi kiya (fake hash ya bcryptjs use kiya). bcrypt-specific claims real bcrypt 5.1.1 aur 6.0.0 se alag se verify kiye gaye.
- Frontend ki files share nahi hui, isliye frontend ke baare mein koi code-level claim nahi hai.

---

## 2. Pichhle analysis par verdict

| Claim (pichhle analysis se) | Verdict | Evidence |
|---|---|---|
| Booking: transaction + conditional `updateMany` (date > now, seats ≥ tickets) + retry | ✅ Sahi | `bookingRepository.ts:81-126`; 20-parallel test |
| Price snapshot same transaction mein | ✅ Sahi | `:118-119` (`totalPrice: event.ticketPrice * tickets`) |
| Cancel: 404/403/409/400 + CONFIRMED guard, seats sirf ek baar restore | ✅ Sahi | `:59-76, 140-189`; double-cancel test |
| Clock injection, typed errors, asyncHandler, 7 search filters, INTEGER money, FK RESTRICT, OpenAPI 3.0.3 + Swagger, single-origin CORS, stack trace leak nahi | ✅ Sahi | Code + tests |
| Roadmap ke P1/P2 gaps (pagination, `GET /events/:id`, totalSeats, currency, logout…) | ✅ Sach mein missing | OpenAPI `/api/events/{id}` par sirf `put` aur `delete` hain |
| "Register USER role force karta hai" | ⚠️ Aadha sahi | Controller client ka `role` hata deta hai ✅; USER default `authService` (missing) mein hai |
| Statuses / enums | ⚠️ Aadha sahi | Booking mein `cancelledAt` bhi hai; `role`, `category`, `status` plain TEXT hain (DB-level enum nahi) |
| Categories | ⚠️ Correction | Lowercase hain: `concert \| conference \| sports \| theatre` |
| "dateTime/category par index nahi hai" | ❌ Galat | `migration.sql:46, 49` par index hain |
| "CHECK constraints hain" | ❌ Galat | Ek bhi CHECK nahi hai (`seats ≥ 0` sirf app-level par hai) |
| "Event code unique case-insensitive hai" | ❌ Galat | `migration.sql:43` case-sensitive hai → `JAZZ-01` aur `jazz-01` dono ban jaate hain ✅ |
| "SQLite timezone drop kar deta hai" | ❌ Galat | Prisma INTEGER epoch-ms store karta hai ✅. **Asli risk** bina offset wala input hai: `"2026-12-25T18:00"` UTC server par 18:00Z banta hai, IST server par 12:30Z. Fix: `z.string().datetime({ offset: true })` |
| "Seats kam hon to 409" | ❌ Galat | Asal mein 400 `VALIDATION_ERROR` aata hai ✅ |
| ADMIN-only routing, service-level 409s, seed idempotency, login enumeration, bcrypt cost, retry policy, `.env`, CI | ❓ | Files missing hain (§5). Note: register ka 409 khud ek email-enumeration signal hai |

---

## 3. Findings + fix code

### F-01 🔴 High ✅: JWT secret ka public fallback

**Kahan:** `src/config/env.ts:15`
```ts
jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-change-me',
```

**Proof** (`01-env-and-jwt-secret.test.ts`):
- `JWT_SECRET` unset aur `NODE_ENV=production` ho to secret = `'dev-secret-change-me'`.
- Is string se `{ role: 'ADMIN' }` sign kiya aur admin-only route par bheja → **200**.

**Impact:** agar deploy par env var miss ho gaya (PaaS par ye aam galti hai), to public repo padhne wala koi bhi admin token bana sakta hai.

**Fix** (patch: `env.ts`):
```ts
function resolveJwtSecret(raw: string | undefined, nodeEnv: string): string {
  const secret = raw?.trim();
  const isLocal = nodeEnv === 'development' || nodeEnv === 'test';
  if (!secret) {
    if (isLocal) return DEV_FALLBACK_JWT_SECRET; // sirf local ke liye
    throw new Error('JWT_SECRET is required. Set it in .env (or set NODE_ENV=development ...)');
  }
  if (nodeEnv === 'production' && (secret.length < 32 || PLACEHOLDER_SECRETS.has(secret))) {
    throw new Error('JWT_SECRET must be a random value of at least 32 characters in production.');
  }
  return secret;
}
```
- Ab `NODE_ENV` unset hone par bhi fallback **nahi** milta. Kai PaaS par yahi default hota hai, aur yahi asli hole tha.
- Secret generate karne ke liye: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`

**Tests:** `hardening.env.test.ts` (secret ke 7 cases + baaki settings ke 5).

---

### F-02 🔴 High (supply chain) ✅: npm audit mein 10 vulnerabilities

| Package (chain) | Severity | Kab expose hota hai | Fix | Verified |
|---|---|---|---|---|
| `tar` 6.2.1 ← `@mapbox/node-pre-gyp` ← `bcrypt` 5.1.1 (25 advisories: path traversal, hardlink/symlink) | Critical | `npm install` ke waqt (prebuilt binary download karke extract karta hai) | `bcrypt@^6.0.0` (prebuilds package mein hi hain, `tar` ki zaroorat nahi) | ✅ |
| `rimraf` → `glob` (wahi chain) | Moderate ×2 | Install ke waqt | Wahi | ✅ |
| `effect` 3.21.0 ← `@prisma/config` ← `prisma` (ReDoS, GHSA-7589-6fvf-x4pw) | High | Sirf Prisma **CLI** chalate waqt | `overrides: effect ^3.22.6` | ✅ |
| `deepmerge-ts` 7.1.5 ← wahi chain (GHSA-ggr8-5vv4-36mx) | High | Sirf CLI | `overrides: deepmerge-ts ^8.0.2` | ✅ |
| `@prisma/config`, `prisma` | High | Upar wale packages ke parent | Wahi | ✅ |
| `zod` 3.25.76 (GHSA-mrhx-c7xc-m3w5, unbounded arrays par memory exhaustion) | High | Runtime, lekin sirf tab jab user input par `.max()` ke bina `z.array` ho | Abhi: arrays par `.max()` + body limit 32kb (patch mein). Baad mein: zod 4.6.7 | ⚠️ Mitigation |

**Important nayi findings:**
- ✅ **Prisma 7.10.1 par upgrade karne se `effect` fix NAHI hota.** Prisma 7.10.1 bhi `effect@3.20.0` exact pin karta hai (≤3.22.0 vulnerable hai), aur npm ulta Prisma 6.12 par downgrade suggest karta hai. Isliye `overrides` sahi rasta hai. Meri pichli note "fix: prisma 7" galat thi.
- ✅ `prisma` aapki devDependencies mein hai, phir bhi lockfile use **prod** mark karta hai (`dev=false, peer=true`), kyunki ye `@prisma/client` ki optional peer dependency hai. Iska matlab production mein `npm ci --omit=dev` bhi Prisma CLI aur `effect` install karega.
- ✅ **Runtime exposure nahi hai:** poora patched server load karne par `effect`, `@prisma/config` aur `deepmerge-ts` mein se **koi bhi load nahi hota**.
- ✅ `bcrypt@6` ka API same hai (`hash`/`compare`). **Real bcrypt 5.1.1 se bana hash bcrypt 6 ne verify kar liya**, to purane users login karte rahenge.
- ✅ Overrides ke saath Prisma CLI ke `validate`, `generate`, `migrate dev`, `migrate deploy`, `migrate status` aur `migrate diff` sab chalte hain. Migration diff abhi bhi aapke `migration.sql` se identical hai.

| Combination | npm audit |
|---|---|
| Abhi (as shipped) | 10 (1 critical, 7 high, 2 moderate) |
| + `bcrypt@^6.0.0` | 5 high |
| + zod 4.6.7 | 4 high |
| + Prisma 7.10.1 (badi migration) | 3 high (`effect` bacha rehta hai) |
| **bcrypt 6 + helmet + rate-limit + overrides (recommended Phase 0)** | **1 high (zod, mitigated)** |

**Fix** (poori file reference ke liye: `audit/patches/package.phase0.json`):
```bash
cd backend
npm i bcrypt@^6.0.0 helmet@^8.3.1 express-rate-limit@^8.7.6
npm i -D @types/bcrypt@^6.0.0 @types/express@^4.17.25
```
```jsonc
// package.json mein (top level par)
"overrides": {
  "effect": "^3.22.6",
  "deepmerge-ts": "^8.0.2"
}
```
Phir `npm install && npm audit` chalaiye. Expected result: 1 high (zod).

---

### F-03 🟠 Medium ✅: errorHandler client errors ko bina log ke 500 bana deta hai

**Kahan:** `src/middleware/errorHandler.ts:63-68` (catch-all) aur `:53` (`err.errors`, jo Zod 4 mein hai hi nahi).

**Proof** (`02-error-handler.test.ts`):

| Input | Abhi | Hona chahiye |
|---|---|---|
| Prisma P2002 (unique) | 500 | 409 |
| Prisma P2003 (FK) | 500 | 409 |
| Prisma P2025 (record nahi mila) | 500 | 404 |
| Body > 100kb | 500 | 413 |
| `Content-Type: application/json; charset=latin1` | 500 | 415 |
| Malformed JSON | 400 ✅ | 400 |
| Koi bhi unexpected error | 500, **log nahi hota** | 500 + log |

Iske alawa, Zod messages mein field ka path nahi hota. `"Required; Required"` se pata nahi chalta ki kaunsa field missing hai.

**Fix** (patch, main hissa):
```ts
function mapPrismaError(err: Prisma.PrismaClientKnownRequestError): MappedError | null {
  switch (err.code) {
    case 'P2002': { // unique
      const target = err.meta?.target;
      const fields = Array.isArray(target) ? target.join(', ') : undefined;
      return { status: 409, code: 'CONFLICT',
        message: fields ? `A record with this ${fields} already exists` : 'A record with the same unique value already exists' };
    }
    case 'P2003': return { status: 409, code: 'CONFLICT', message: 'The operation conflicts with related records' };
    case 'P2025': return { status: 404, code: 'NOT_FOUND', message: 'Resource not found' };
    default: return null;
  }
}
// body-parser errors: err.status (400/413/415) + err.expose === true → wahi status, JSON shape same
// ZodError: err.issues (Zod 3 aur 4 dono mein) → same message + details: [{ path, message }]
// baaki sab: logError(err, req) → 500 INTERNAL_ERROR
```
- `createErrorHandler(logger)` injectable hai. Tests mein silent logger diya ja sakta hai, aur baad mein pino lagaya ja sakta hai.

**Backward compatibility:**
- Response ka shape same hai (`{ error: { code, message } }`), aur malformed JSON wala response bilkul same hai.
- ⚠️ Zod errors mein naya `details` field judta hai. Agar aapke tests poora error body `toEqual` se compare karte hain, to unhe `toMatchObject` karna padega.

**Tests:** `hardening.errorHandler.test.ts` (10).

---

### F-04 🟠 Medium ✅: races mein data safe, lekin haarne wale request ko 500

Services check-then-act karti hain: pehle check, phir write. DB constraints data ko bacha lete hain ✅, lekin error sahi status par map nahi hota:

| Race | Abhi | Patch ke baad |
|---|---|---|
| Do admins ek saath same event code create karein | Ek ko 201, doosre ko **500** (P2002) | 409 ✅ |
| Admin delete kare (hasBookings check pass hone ke baad) aur usi waqt nayi booking aaye | **500** (P2003), dono rows safe | 409 ✅ |
| User delete ho gaya ya DB reset hua, phir purane JWT se booking | **500** (P2003, rollback ✅) | 401 `User no longer exists` ✅ (F-10) |

⚠️ `hasBookings` (`eventRepository.ts:121`) CANCELLED bookings ko bhi ginta hai. Isliye jis event ki saari bookings cancel ho chuki hain, wo bhi delete nahi hoga. History retention ke liye ye sahi bhi ho sakta hai, ye product decision hai (§6).

**Tests:** `db-races.test.ts` aur `createApp.smoke.test.ts`.

---

### F-05 🟠 Medium ✅: auth par rate limit nahi, security headers nahi

**Kahan:**
- `src/routes/authRoutes.ts:7-8`: koi rate limiter nahi.
- `src/app.ts:32-33`: helmet nahi, aur `X-Powered-By: Express` header on hai.

**Fix** (naya `src/middleware/security.ts`):
```ts
export function createSecurityHeaders({ docsHtml }: SecurityHeaderOptions): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        // Sirf exact pinned Swagger bundle + exact inline bootstrap ka sha256. Dono HTML se apne aap nikalte hain.
        scriptSrc: ["'self'", ...externalScriptSources(docsHtml), ...inlineScriptHashes(docsHtml)],
        upgradeInsecureRequests: null, // http://localhost docs chalte rahein
      },
    },
  });
}

export function createAuthRateLimiter({ windowMs = 15 * 60 * 1000, limit = 20 } = {}): RequestHandler {
  return rateLimit({
    windowMs, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Please try again later.' } });
    },
  });
}
```

`app.ts` mein ye badlav hain:
- `app.disable('x-powered-by')`.
- `TRUST_PROXY` env se `app.set('trust proxy', hops)`. Render/Railway/Nginx ke peeche real client IP isi se milta hai. Iske bina saare users ek hi IP dikhenge aur ek hi limit share karenge.
- `express.json({ limit: '32kb' })`.
- Rate limit `NODE_ENV=test` mein default se off hai, taaki aapke existing tests ko 429 na mile. `createApp({ rateLimit: true })` se on ho jata hai.

**Browser proof ✅** (Chromium 153 + Playwright):

| Setup | Result |
|---|---|
| Original HTML + plain `helmet()` | **Blank page**. 2 CSP violations: CDN bundle aur inline script |
| Patched HTML + patched CSP | Render ✅. Title "Event Ticket Booking System API", 12 operations, 0 CSP violations, 0 SRI errors, same-origin fetch → 200 |

Matlab plain `helmet()` lagate hi Swagger toot jaata. Isliye ye specific CSP banayi gayi hai. Policy har path par same hai, to docs router chahe kisi bhi path par ho, kaam karegi.

**Notes:**
- ⚠️ Rate limit ka store in-memory hai, yani har process ka alag. Multiple instances chalane par Redis store chahiye (P5).
- Pichhle plan mein "5/min/IP" tha. Maine 20 per 15 min rakha hai: ye chhote bursts allow karta hai lekin lambi brute force rok deta hai. Dono values configurable hain.

**Tests:** `hardening.security.test.ts` (7) + smoke test (21vi koshish → 429).

---

### F-06 🟠 Medium ✅: `JWT_EXPIRES_IN="3600"` ka matlab 3.6 second

**Kahan:** `env.ts:16`. Env vars hamesha string hote hain, aur `jsonwebtoken` bina unit wali string ko **milliseconds** samajhta hai.

**Proof:** `"3600"` wala token 3 second mein expire hua; `"86400"` wala 86 second mein.

**Fix:**
```ts
function normaliseExpiresIn(raw: string | undefined): string {
  const value = raw?.trim() || '1d';
  return /^\d+$/.test(value) ? `${value}s` : value; // "3600" → "3600s"; "2h" waisa hi rahega
}
```
Patch mein `PORT` validation bhi hai: `PORT=abc` par saaf error aata hai, aur khali `PORT` pehle ki tarah 4000 maana jaata hai.

---

### F-07 🟠 Medium ⚠️: SQLite + Prisma default pool mein concurrent bookings atakti hain

Ye harness debug karte waqt mila: shuru mein booking tests timeout ho rahe the.

**Measurement** (aapke `bookingRepository` jaisa exact transaction shape, Prisma 6.19.3, SQLite 3.46, 2 vCPU):

| Config | Parallel bookings | Time | Errors |
|---|---|---|---|
| Default pool | 2 | 43 ms | — |
| Default pool | 3 | 10.2 s | P1008 socket timeout ×4 |
| Default pool | 5 | 35.5 s | P1008 ×13, P2028 ×2 |
| Default pool | 20 | >140 s (process kill kiya) | Har ~5s par P1008/P2028 |
| Default pool + WAL | 20 | >75 s (kill kiya) | WAL akela fix nahi karta |
| **`?connection_limit=1`** | 20 | **143 ms** | Koi nahi; exactly 5 winners ✅ |

**Wajah** (SQL log se ✅): Prisma ka interactive transaction `BEGIN IMMEDIATE` chalata hai, aur SQLite ek time par sirf ek writer allow karta hai. Pool ke baaki connections busy-lock par wait karte hain aur engine threads block ho jaate hain. Isse ~5 second ke timeout steps bante hain.

**⚠️ Ye inferred kyun hai:**
- Retry loop mera stand-in tha, kyunki aapka `runWithSqliteRetry` missing hai.
- Production host mein kitne CPU hain, ye pata nahi.
- Lekin ye atkaav engine-level par hai. Retry policy use sirf lamba ya chhota kar sakti hai.

**Fix** (1 line, `.env`):
```
DATABASE_URL="file:./prod.db?connection_limit=1"
```
SQLite waise bhi ek hi writer allow karta hai, to isse kuch nahi khota. Bas queueing SQLite ke busy-lock ki jagah Prisma ke pool mein hone lagti hai. Lambe time ke liye, ya multiple instances ke liye: Postgres.

**Recommendation:** agar aapka apna concurrency test hai, to use default URL ke saath 20+ parallel requests par chala kar dekhiye. Assessment reviewers aksar yahi test karte hain.

---

### F-08 🟠 Medium ✅⚠️: PUT `seatsAvailable` se lost update

**Kahan:**
- `eventRepository.ts:106-108` seats ki absolute value likhta hai.
- `UpdateEventData = Partial<CreateEventData>` (`:27`) mein `seatsAvailable` bhi shamil hai.
- Seats badhane ke liye atomic `add-seats` (`:110-114`, increment) alag se maujood hai.

**Proof ✅:**
1. Admin ne edit form khola, us waqt seats 10 thi.
2. Beech mein 3 bookings hui, seats 7 reh gayi.
3. Admin ne PUT mein `seatsAvailable: 10` bheja, to seats wapas 10 ho gayi.
4. Total capacity **13** ban gayi, yani oversell.

**⚠️** Ye tabhi hota hai jab `updateEventSchema` (missing file) ye field allow kare. Mere stand-in mein `createEventSchema.partial()` tha.

**Fix** (snippet. Ye product decision hai, isliye patch mein nahi):
```ts
// eventSchemas.ts — PUT mein seats ka field hi nahi
export const updateEventSchema = createEventSchema.omit({ seatsAvailable: true }).partial().strict();

// eventRepository.ts — defense in depth
async update(id: string, data: UpdateEventData): Promise<EventRecord> {
  if (data.seatsAvailable !== undefined) {
    // Absolute seat count concurrent bookings ke saath race karta hai
    throw new ValidationError('Use POST /api/events/:id/add-seats to change seat availability');
  }
  return this.prisma.event.update({ where: { id }, data });
}
```
Seats kam karne ke liye `remove-seats` banaiye, jisme conditional `updateMany where seatsAvailable >= n` ho. Ye booking wala hi pattern hai.

---

### F-09 🟡 Low-Medium ✅: email/event code ka case aur password policy

**Proof:**
- `Alice@x.com` aur `alice@x.com` se **2 alag accounts** ban jaate hain. `authController.ts:7` sirf trim karta hai, aur `User_email_key` case-sensitive hai. Login bhi case-sensitive hai.
- Event code `JAZZ-01` aur `jazz-01` dono ban jaate hain (`migration.sql:43`).
- Password ka min 6 hai aur koi max nahi (`authController.ts:8`).
  - **Real bcrypt 6.0.0 par proof:** 72 bytes ke baad ka text ignore hota hai. Alag tail wala password bhi match ho gaya ✅.
- Client ka bheja `role: 'ADMIN'` hata diya jaata hai ✅ (ye achha hai).

**Fix (patch):**
```ts
const emailSchema = z.string().trim().toLowerCase()
  .email('Valid email is required').max(254, 'Email is too long');

password: z.string()
  .min(8, 'Password must be at least 8 characters')
  .refine((v) => Buffer.byteLength(v, 'utf8') <= 72, { message: 'Password must be at most 72 bytes' }),
```
- Naya password rule login par **nahi** lagaya. Isliye purane 6-character password wale users login karte rahenge.
- **Companion migration** (patch mein): `prisma/migrations/20261221000000_normalize_user_emails/migration.sql`
  ```sql
  UPDATE "User" SET "email" = lower(trim("email")) WHERE "email" <> lower(trim("email"));
  ```
  - Iske bina `Alice@…` jaise purane users login nahi kar paate.
  - Tested ✅: clean case mein emails lowercase ho jaate hain.
  - Duplicate case (`Dave@` + `dave@`) mein UNIQUE ki wajah se poora statement fail hota hai, aur **ek bhi row nahi badalti**.
  - Real `prisma migrate deploy` se `Admin@Example.com` → `admin@example.com` hua.
  - Duplicates pehle dhoondhne ke liye: `SELECT lower(trim("email")), COUNT(*) FROM "User" GROUP BY 1 HAVING COUNT(*) > 1;`
- `prisma/seed.ts` mein `ADMIN_EMAIL` bhi lowercase kiya, warna seeded admin login nahi kar paata.
- Frontend register form ka minimum 6 se 8 karna hoga. OpenAPI update patch mein hai.
- ❓ Event code ka fix (`eventSchemas.ts` missing hai):
  ```ts
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,20}$/, 'Code: 3-20 chars, A-Z 0-9 -'),
  ```
  Saath mein migration `UPDATE "Event" SET "code" = upper(trim("code"));` (wahi duplicate-safe pattern) chahiye, aur `findByCode` mein bhi same normalisation.

**Tests:** `hardening.authController.test.ts` (7) + smoke test (Mixed@Case se register karke lowercase se login).

---

### F-10 🟡 Low ✅: JWT verification ki kamiyan

**Kahan:** `authMiddleware.ts:21, 28`

**Proof:** `alg: none` reject hota hai ✅ (ye achha hai). Lekin:
- HS512 token (sahi secret se sign kiya hua) accept ho jaata hai, kyunki `algorithms` pin nahi hai.
- User delete hone ya ADMIN se USER demote hone ke baad bhi purana ADMIN token admin route par **200** deta hai. Ye expiry tak chalta hai (default 1 din).
- `Authorization: bearer <token>` (lowercase) par 401 aata hai, jabki RFC 7235 ke hisaab se scheme case-insensitive hona chahiye.

**Fix (patch):**
```ts
const decoded = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
if (scheme?.toLowerCase() !== 'bearer' || !token || rest.length > 0) { ... }

// app.ts
const authenticate = createAuthenticateMiddleware(env.jwtSecret, {
  resolveUser: async (id) => {
    const user = await userRepo.findById(id);
    return user && isRole(user.role) ? { id: user.id, email: user.email, role: user.role } : null;
  },
});
```
- `resolveUser` optional hai. Isko na dein to behaviour bilkul purana rehta hai, aur saare purane error messages same hain.
- Cost: har authenticated request par 1 primary-key query. SQLite par ye negligible hai.
- ❓ Agar `authService` `jwt.sign` mein HS256 ke alawa koi algorithm deta hai, to `JWT_ALGORITHMS` update karein. Default HS256 hi hai.
- **Plan note:** deletion aur demotion ab turant lagu hote hain. Isliye roadmap ka "JWT 15m" refresh tokens (P5) aane tak ruk sakta hai. Bina refresh token ke 15-minute ka token user ko har 15 minute mein logout karega.

**Tests:** `hardening.authMiddleware.test.ts` (8) + smoke test (deleted user → 401, demoted admin → 403).

---

### F-11 🟡 Low ✅: money overflow aur negative tickets (defense in depth)

**Proof:**
- ₹10,000 (1,000,000 paise) × 2200 tickets = 2.2 billion, jo Int32 se bada hai. Prisma P2023 deta hai → **500**. Rollback hota hai ✅, seats safe rehti hain.
- Repository `tickets: -5` accept kar leti hai → seats 10 se **15**, aur totalPrice −5000. Schema layer shayad ise rokti ho, lekin ❓ kyunki `bookingSchemas.ts` missing hai.

**Fix (patch, `bookingRepository.ts`):**
```ts
assertValidTicketCount(tickets); // transaction se pehle: integer ≥ 1 hona chahiye
// ... transaction ke andar:
const totalPrice = event.ticketPrice * tickets;
if (totalPrice > MAX_INT32) {
  // Andar throw karne se seat decrement bhi rollback hota hai
  throw new ValidationError('Booking total exceeds the maximum supported amount');
}
```
Ab dono cases 400 dete hain aur seats waisi hi rehti hain (verified). Lambe time ke liye: per-booking ticket cap (P2: max 10) ya BigInt.

---

### F-12 🔵 Low ⚠️: cancel par 403 vs 404

**Kahan:** `bookingRepository.ts:64-69`. Doosre user ki booking par 403 aata hai aur na-maujood booking par 404, to response se pata chal jaata hai ki booking exist karti hai. IDs UUID hain, isliye guess karna practically mushkil hai, aur isi wajah se severity Low hai.

**Fix** (snippet. Patch mein nahi, kyunki aapke existing tests shayad 403 expect karte hain):
```ts
if (!booking || booking.userId !== userId) throw new NotFoundError('Booking not found');
```

---

### F-13 🔵 Info ✅

| Item | Status |
|---|---|
| OpenAPI `servers` mein `http://localhost:4000` hard-coded hai (`openApiSpec.ts:20`), to deploy par "Try it out" toot jaata hai | Patch: `'/'` ✅ |
| Swagger `swagger-ui-dist@5` floating version par hai, bina SRI ke (`:229, 233`) | Patch: `5.36.0` + `sha384` SRI ✅. unpkg se aaye bytes npm tarball se match kiye |
| Register/login ke 400/429 responses documented nahi; password `minLength: 6` | Patch ✅ |
| Spec mein `PUT /api/events/{id}` ka `requestBody` nahi hai | Snippet: `UpdateEventRequest` schema (CreateEventRequest − `seatsAvailable`, koi field required nahi) + `requestBody: jsonBody('UpdateEventRequest')` |
| `@types/express` ^5 hai, jabki runtime express 4 hai | `^4.17.25` par pin karein (dono ke saath typecheck ✅) |
| Repository `search()` past events bhi lautata hai | ⚠️ Product decision (§6) |
| Search sirf ASCII ke liye case-insensitive hai | Info |
| ESLint type-aware nahi hai (`recommendedTypeChecked` nahi), to floating promises pakde nahi jaate | Phase 5 |
| `User` aur `Booking` mein `updatedAt` column nahi hai | Data dictionary note |
| Koi CHECK constraint nahi (jaise `seatsAvailable >= 0`) | Optional hardening |

---

## 4. Patch kaise apply karein

```bash
# patch file download karke repo root mein rakhiye (patch ke paths: backend/...)
git checkout -b chore/phase0-hardening
git apply --check phase0-hardening.diff && git apply phase0-hardening.diff

cd backend
npm i bcrypt@^6.0.0 helmet@^8.3.1 express-rate-limit@^8.7.6
npm i -D @types/bcrypt@^6.0.0 @types/express@^4.17.25
# package.json mein "overrides" block add karein (F-02 dekhiye), phir:
npm install && npm audit          # expected: 1 high (zod)

npm run prisma:migrate            # email normalisation wali migration
npm run typecheck && npm test && npm run lint
```

**Patch mein kya hai (16 files):**
- **Modified (7):** `src/app.ts`, `src/config/env.ts`, `src/controllers/authController.ts`, `src/middleware/errorHandler.ts`, `src/middleware/authMiddleware.ts`, `src/repositories/bookingRepository.ts`, `src/docs/openApiSpec.ts`.
- **Modified (1):** `prisma/seed.ts`.
- **Naye (2):** `src/middleware/security.ts`, `prisma/migrations/20261221000000_normalize_user_emails/migration.sql`.
- **Naye tests (6):** `tests/hardening/*.test.ts` (49 tests).

**`.env` / `.env.example` mein ye add karein:**
```
NODE_ENV=production
JWT_SECRET=<48 random bytes, base64url>
JWT_EXPIRES_IN=1d                          # unit ke saath likhiye ("3600" ab seconds maana jayega)
DATABASE_URL="file:./prod.db?connection_limit=1"
TRUST_PROXY=1                              # sirf tab jab aap ek reverse proxy ke peeche hon
```

**Agar adjust karna pade:**
1. Agar `openApiSpec.ts` `src/docs/` mein nahi hai, to 2 jagah import path badlein: `src/app.ts` aur `tests/hardening/hardening.security.test.ts`.
2. Agar aap tests ko source ke saath (colocated) rakhte ho, to `tests/hardening/` ko move karke relative imports badlein.
3. Jo tests Zod error body ko `toEqual` se compare karte hain, unhe `toMatchObject` karein (naya `details` field).
4. Agar `authService` HS256 ke alawa kisi algorithm se sign karta hai, to `JWT_ALGORITHMS` update karein.

**Behaviour changes ki checklist:**

| Change | Kis par asar |
|---|---|
| `JWT_SECRET` zaroori hai (fallback sirf `NODE_ENV=development` ya `test` mein) | Local `.env`, deploy |
| Register par password 8–72 bytes (login par koi badlav nahi) | Frontend form, tests |
| Emails lowercase (+ migration) | Purane mixed-case users; migration inhe cover karti hai |
| Jahan pehle 500 tha, wahan ab 409/404/413/415 | Jo tests 500 expect karte the |
| Auth rate limit 20 / 15 min / IP (test mode mein off) | Load tests |
| Body limit 100kb se 32kb | Bade payloads (koi expected nahi) |
| Deleted user ka token → 401; demoted admin → turant 403 | — |
| Swagger pinned + SRI, `servers: '/'` | — |

---

## 5. Missing files: please share karein

| File | Kyun zaroori hai |
|---|---|
| `src/routes/eventRoutes.ts`, `bookingRoutes.ts`, `docsRoutes.ts` | **Sabse important authz check:** ADMIN-only routing (`requireRole`). Swagger ka path bhi yahin hai |
| `src/services/authService.ts` | USER force, login enumeration (uniform error?), bcrypt cost, hash leak, `jwt.sign` ka algorithm |
| `src/services/eventService.ts`, `bookingService.ts` | Service-level 409s, check-then-act, cancellation rules |
| `src/validation/eventSchemas.ts`, `bookingSchemas.ts` | F-08 (PUT mein seatsAvailable), F-11 (tickets bounds), zod arrays par `.max()`, datetime offset |
| `src/utils/prismaTransaction.ts` | Retry policy (F-07) |
| `src/utils/seed.ts` | Seed idempotency, admin creation |
| `src/types/domain.ts` + Express `req.user` typing | ROLES, categories |
| `src/server.ts` | Graceful shutdown, Prisma disconnect |
| `prisma/schema.prisma` | Reconstructed schema confirm karne ke liye |
| `tsconfig.json`, `tsconfig.test.json` | Strict flags |
| `.env.example`, `.github/workflows/*` | Secrets ka documentation, CI |
| `frontend/src/api/axios.ts` (+ auth context) | Token kahan store hota hai (localStorage vs memory), 401 handling |

## 6. Open questions (fixes se jude)

1. Kya `updateEventSchema` `seatsAvailable` allow karta hai? Seats ghatane ki zaroorat bhi hai (`remove-seats`)? (F-08)
2. Jis event ki saari bookings cancel ho chuki hain, use delete hone dena hai ya history ke liye block rakhna hai? (F-04)
3. Search mein past events dikhne chahiye? (F-13)
4. Production mein Node ka kaunsa version hai? helmet 9 ko Node ≥ 22 chahiye. Patch helmet 8.3.1 use karta hai, jo Node 18+ par chalta hai.
5. Deploy kahan hoga? PaaS par kitne proxies hain (isse `TRUST_PROXY` tay hoga)? Single instance hai?
6. Cancel par 403 rakhna hai ya 404 karna hai? (F-12)

Pichhle analysis ke open questions bhi abhi khule hain: single org vs multi-organizer, payments, cancellation window aur refund %, max tickets, sirf INR/IST, SQLite vs Postgres, wagairah.

## 7. Agla step: approval

**Proposed order:**
1. **Phase 0 (ye patch):** security aur correctness hardening. Kaam ready hai, aapko bas apply aur review karna hai. Roadmap ke P1 ke 2 items (helmet aur auth rate limit) isi mein aa gaye hain.
2. **Phase 1 (roadmap ke baaki items):** uniform login error, `totalSeats` + `currency`, pagination, `GET /api/events/:id`, logout.
   - Plan note: "JWT 15m" ko refresh tokens (P5) ke saath le jaane ka suggestion hai (F-10 dekhiye).

**Phase 1 ki coding tabhi shuru hogi jab aap approve karenge.** Bataiye:
- **(a)** Phase 0 patch theek hai → Phase 1 shuru karun?
- **(b)** Pehle missing files (§5) bhejoge → main ❓ items close karke patch update karun?
- **(c)** Plan mein koi badlav chahiye?
