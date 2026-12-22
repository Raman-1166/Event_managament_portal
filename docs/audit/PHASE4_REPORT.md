# Phase 4 (delivery 1: backend): Implementation Report

**Date:** 2026-12-21
**Base:** aapki 20 files + `phase0-hardening.diff` + `phase1-features.diff` + `phase2-features.diff`.
Phase 3 frontend (Marquee) unchanged hai.

**Labels:**
- ✅ **Verified:** is sandbox mein run karke check kiya.
- ⚠️ **Inferred / decision:** reasoning se nikala, ya maine default se decision liya.
- ❓ **Unverified:** un files par depend karta hai jo maine nahi dekhi.

**Scope (aapke jawab):**
- Har event ka **ek owner** hota hai.
- Audit log **management actions** record karta hai.
- **Backend pehle** aata hai. UI delivery 2 mein aayega.
- **Saare** Phase 4 items is delivery mein hain.
- Stand-in files ke liye **snippets** hain, P1/P2 jaisa.
- Phase 3 delivery 2 ke jawab bhi shaamil hain: Upcoming/Past/All filter ✅ aur If-Match ✅.

---

## 0. TL;DR

| # | Item | Status |
|---|---|---|
| 1 | **ORGANIZER role** + event ownership | ✅ migration · rules · repository (ownership check transaction ke andar) · controller · OpenAPI. ❓ S2 types, S4 eventService, S6 routes. |
| 2 | Drafts sirf owner + admin ko dikhte hain, aur lists mein `?owner=` filter | ✅ rules · controller · repository. ❓ S4. |
| 3 | User/role management: `GET /api/users`, `PUT /api/users/:id/role` | ✅ Poora diff mein hai (sab nayi files). |
| 4 | Owner change: `PUT /api/events/:id/owner` (admin only) | ✅ repository · controller. ❓ S4 service, S6 route. |
| 5 | **Audit log**: `AuditLog` table aur `GET /api/audit-logs` | ✅ 7 management actions, write ke **same transaction** mein. |
| 6 | **Optimistic concurrency**: `version` + `If-Match` → 412 | ✅ Har management write par. |
| 7 | Upcoming / Past / All: `/search` par `?when=` | ✅ rules · controller. ❓ S4. |
| 8 | Edit guards: Phase 3 live probe ke **dono gaps band** | ✅ Past date → 400. Started/COMPLETED event par add-seats → 400. COMPLETED reschedule → 409. Start ke baad capacity frozen. |
| 9 | Specific error codes + length limits | ✅ 12 × 409, 1 × 412, 2 × 403. **Messages unchanged.** ❓ S5 limits, S7 `EMAIL_TAKEN`. |

**Deliverables** (`audit/patches/`):

| File | Kya hai |
|---|---|
| `phase4-features.diff` | **37 files, 4214 lines.** Isme hain: 20 src files (7 aapki, 2 jo maine pehle banayi thi, 11 nayi), 1 migration, 11 nayi test files (9 specs = 126 tests, + 2 helpers) aur 5 updated purane tests. P0 → P1 → P2 ke **upar** `git apply` karein. sha256 `357a7049…61a6bd` |
| `phase4-missing-files.md` | Un files ke snippets jo share nahi hui: S1 `schema.prisma`, S2 `types/domain`, S3 `Request.user` typing, S4 eventService, S5 eventSchemas, S6 eventRoutes, S7 authService, S8 seed, aur S9 frontend (⚠️ organizer gap + 2-line fix). |

P0, P1, P2 ke diffs aur Phase 3 ka zip/diff **nahi** badle.

**Verification** ✅:

| Check | Result |
|---|---|
| Phase 4 suite | **426/426** (40 files). 126 naye shipped tests, 13 naye harness e2e, aur regression ke liye purane 287. |
| Purane suites | Original + P0: 98/98. P1: 138/138. P2: 287/287. Sab unchanged. |
| TDD | Code likhne se **pehle** 10/10 nayi test files fail hui: 74 failed, 4 passed, 6 skipped. 5 files to import bhi nahi ho paayi. |
| Mutation testing | 66 jaan-boojh kar daale gaye bugs. Pehla run 61/66 tha. 5 survivors se 5 naye tests bane. **Final 66/66.** |
| Typecheck | src **+ tests**, `@types/express` 4.17.25 aur 5.0.6 (aapke lockfile wala) dono par 0 errors |
| ESLint (aapka config) | 0 problems |
| Migration | Drift nahi hai, aur negative control exit 2 deta hai. Phase 2 DB (data ke saath) par asli `prisma migrate deploy`: **17/17** checks. |
| Live HTTP e2e | Chalte server par **104/104** checks |
| **Phase 3 UI on Phase 4 API** | Purane browser smokes bina badlav ke chale. User **19/19**, admin **17/17**. Koi console error, failed request ya 5xx nahi. ⚠️ **ORGANIZER accounts ke liye ek gap** hai, dekhein §5.6. |
| `git apply` | Fresh tree (aapki 20 files) par P0 → P1 → P2 → P4 clean lagta hai, bina warning ke. 37/37 files identical hain, aur result ki **saari 80** src/test/prisma files bhi. Reverse check bhi clean. |

---

## 1. Maine kaun se decisions default se liye (⚠️ please confirm)

Har decision ek constant ya ek chhoti function hai: `config/eventRules.ts`, `config/auditRules.ts` ya repository. Badalna
chhota kaam hai, bas number bataiye (D1…D14).

| # | Decision | Maine kya chuna | Kyun | Alternative |
|---|---|---|---|---|
| D1 | **Purane events ka owner** | **Koi nahi** (`ownerId NULL`). Unhe sirf admins manage karenge, aur migration mein koi backfill nahi hai. | Guess karke kisi ko owner banana galat ho sakta hai. Admin `PUT /events/:id/owner` se assign kar sakta hai. | Migration mein saare events pehle admin ko de dena (1 SQL line) |
| D2 | Naye event ka owner | **Jo create kare.** Body mein `ownerId` bhejne par 400. | Organizer kisi aur ke naam par event nahi bana sakta | Admin create karte waqt owner choose kare |
| D3 | **Organizer apne event par kya kar sakta hai** | **Sab kuch**: edit, publish/unpublish/complete, seats add, delete. Business rules wahi hain. | "Ek owner" model | Publish ke liye admin approval (naya workflow) |
| D4 | Visibility | Draft sirf owner + admins ko dikhta hai, baaki sabko **404**. Kisi aur ka *published* event manage karne par **403** `NOT_EVENT_OWNER`. Order: 404 → 403 → 412 → rules. | Drafts ki existence leak nahi hoti. Stranger ko version bhi pata nahi chalta (live check 67). | Sab cases mein 403 |
| D5 | Organizer ki lists | `owner` ke bina sirf PUBLISHED. `owner=me` par apne saare statuses. `owner=none` ya kisi aur ka id → 403. USER `owner` bheje → 403. | Ek organizer dusre ke drafts kabhi nahi dekhta | Organizer ko saare published events "owner" ke saath dikhana |
| D6 | Role change kab lagu hota hai | **Turant**, purane token par bhi. P0 ka `resolveUser` har request par DB se role padhta hai. | Demote kiya hua organizer 24 h tak manage nahi kar sakta | Sirf naye login par |
| D7 | Role rules | Apna role khud nahi badal sakte (403 `CANNOT_CHANGE_OWN_ROLE`). Last admin demote nahi ho sakta (409 `LAST_ADMIN`). Jis organizer ke paas events hain, wo **USER nahi ban sakta** jab tak events reassign na hon (409 `USER_OWNS_EVENTS`). | Koi event bina manager ke nahi rehta, aur system bina admin ke nahi rehta | Demote par events auto-unassign |
| D8 | **`when` ka default** | **Koi bound nahi** (sab events), Phase 3 admin list jaisa. `when` sirf `/search` par chalta hai, `GET /events` hamesha upcoming rehta hai. | Phase 3 UI ka behaviour nahi badalta (live check 7) | Default `upcoming`. Delivery 2 ka toggle waise bhi Upcoming se shuru ho sakta hai. |
| D9 | **If-Match** | **Optional.** Header na ho ya `*` ho to check nahi hota. `"3"` aur `3` dono chalte hain. `W/"3"`, list ya junk → 400. Mismatch → **412** `VERSION_MISMATCH`. | Phase 3 UI bina If-Match ke chalti rahe (verified) | **Required** (428 Precondition Required), UI delivery 2 ke baad |
| D10 | ETag | **Header nahi bhejta.** Version body ke `version` field mein hai. | UI ke paas event JSON pehle se hai, aur CORS change nahi chahiye | `ETag` header + `Access-Control-Expose-Headers` |
| D11 | Version kab badhta hai | Har management write par +1. **Booking par kabhi nahi.** No-op write par kuch nahi hota: version same rehta hai aur log entry nahi banti. | Warna har booking admin ke edit ko 412 de deti | Bookings par bhi badhana |
| D12 | **Audit scope aur storage** | 7 actions: `EVENT_CREATED`, `EVENT_UPDATED`, `EVENT_STATUS_CHANGED`, `EVENT_SEATS_ADDED`, `EVENT_DELETED`, `EVENT_OWNER_CHANGED`, `USER_ROLE_CHANGED`. Write ke same transaction mein likha jaata hai. Foreign keys nahi hain, isliye delete ke baad bhi history rehti hai. Actor ka snapshot hota hai, aur before/after mein **sirf badle hue fields** (create/delete par full snapshot). Bookings, logins aur IP log nahi hote. **Retention: koi purge nahi.** | Aapka "management" choice. Same transaction ka matlab: write fail ho to entry bhi nahi banti. | N din ke baad purge job. Bookings bhi log karna. |
| D13 | Audit kaun dekhta hai | Admin sab dekhta hai. Organizer dekhta hai: jo events **abhi** uske hain (poori history), plus wo entries jo uske owner rehte bani thi. Role changes organizer ko nahi dikhte. USER → 403. | Owner change ke baad naya owner purani history dekh sake, aur purana owner apna kaam | Sirf actor-wise filter |
| D14 | Guards aur limits | Naya `dateTime` future mein hona chahiye, par unchanged past date OK hai. COMPLETED event reschedule → 409 `EVENT_COMPLETED`. Start ke baad `totalSeats` frozen (400), jab tak usi request mein future reschedule na ho. Start ke baad add-seats → 400. Name 200 / code 40 / venue 200. Race par 3 attempts, phir 409 `CONCURRENT_UPDATE`. | Phase 3 probe ke gaps. Limits UI ke barabar hain. Unchanged past date ki chhoot isliye hai taaki UI ka "save without changing date" na toote (live check 71). | Started event ko poora read-only karna |

⚠️ **Pichhle defaults abhi bhi provisional hain.** Delivery 2 ka Q1 ("defaults OK?"), Phase 3 d1/d2 ke 15 + 15
defaults, aur P1/P2 ke defaults ka jawab abhi nahi aaya. Jab tak jawab na aaye, sab provisional maane gaye hain.

---

## 2. Apply steps (order zaroori hai)

```bash
git apply audit/patches/phase0-hardening.diff     # agar abhi tak nahi lagaya
git apply audit/patches/phase1-features.diff      # agar abhi tak nahi lagaya
git apply audit/patches/phase2-features.diff      # agar abhi tak nahi lagaya
git apply audit/patches/phase4-features.diff
```

1. **Pehle `prisma/schema.prisma` update karein (S1).** ⚠️
   - Bina iske `prisma migrate dev` drift dekhega. Phir wo ek **nayi migration** banayega jo `ownerId`, `version` aur
     `AuditLog` ko DROP kar degi.
2. Migrate aur generate karein:
   ```bash
   cp prisma/dev.db prisma/dev.db.bak          # backup (aapka DB path jo bhi ho)
   npx prisma migrate dev                      # 20261224000000_phase4_… apply hoga; nayi migration ka prompt NAHI aana chahiye
   npx prisma generate
   ```
   - Production ke liye `npx prisma migrate deploy` use karein.
   - ⚠️ Prisma mein down-migration nahi hoti. Rollback ka matlab hai backup restore karna aur `git apply -R`.
3. **S2 se S7 apply karein.** `npm run typecheck` khud S2/S4 ki jagahein bata dega: `eventController` ke naye
   service calls aur `ManageContext`.
4. Sab check karein:
   ```bash
   npm run typecheck && npm test && npm run lint
   ```
   - Shipped suites mein 380 tests hain (34 files), plus aapke apne tests.
   - Harness ke baaki 46 tests stand-ins par chalte hain, isliye wo aapke paas nahi honge.
5. **S6 aur S7 ke curl checks** chalayein. Route ke liye koi automatic test nahi hai ❓.
6. **Frontend:** USER/ADMIN ke liye kuch nahi karna. ⚠️ Kisi ko ORGANIZER banane se pehle S9 padhein.

---

## 3. API contract changes

| Endpoint | Change | Breaking? |
|---|---|---|
| `GET /api/events`, `GET /api/events/search` | `?owner=me\|none\|<userId>` (USER → 403, ORGANIZER sirf `me`, ADMIN sab). Sirf `/search` par `?when=upcoming\|past\|all`, default koi bound nahi. | Nahi (naye optional params) |
| `GET /api/events/:id` | Draft: owner + admin ko 200, baaki sabko 404 | Nahi |
| `POST /api/events` | ADMIN **ya ORGANIZER**. Owner = creator. Body mein `ownerId`/`version` → 400. Name/code/venue ki max length. | ⚠️ Sirf 200/40/200 se lambe values ke liye (pehle accept hoti thi) |
| `PUT /api/events/:id` | Ownership (403). Optional `If-Match` (412). Naya past `dateTime` → 400. COMPLETED event reschedule → 409. Start ke baad `totalSeats` → 400. | ⚠️ **Behaviour change:** past date aur started event ki capacity pehle 200 deti thi (Phase 3 probe ke gaps) |
| `PUT /api/events/:id/status`, `DELETE /api/events/:id` | ADMIN ya owner ORGANIZER. Optional `If-Match`. | Nahi |
| `POST /api/events/:id/add-seats` | Upar jaisa. Start ke baad (COMPLETED bhi) → 400. | ⚠️ **Haan**, pehle 200 tha (probe gap) |
| `PUT /api/events/:id/owner` | **Naya** (admin only). Body `{ "ownerId": "<id>" \| null }`. Unknown user → 400, USER → 409. | Nahi |
| `GET /api/users` | **Naya** (admin only). `?role=`, `?q=` (name/email), pagination headers. Password hash kabhi nahi aata. | Nahi |
| `PUT /api/users/:id/role` | **Naya** (admin only). Body `{ "role": "USER" \| "ORGANIZER" \| "ADMIN" }`. Rules D7 mein. | Nahi |
| `GET /api/audit-logs` | **Naya** (ADMIN, ORGANIZER). Filters: `action`, `entityType`, `entityId`, `actorId`, aur `from`/`to` (inclusive). Newest first, pagination headers. | Nahi |
| Har Event response | `version` aur `ownerId` add hue | Nahi (additive) |
| 409 / 403 errors | Specific `code` (table neeche). **Messages same hain.** | ⚠️ Sirf un clients ke liye jo `code === 'CONFLICT'` compare karte hain. Phase 3 UI message se match karta hai, isliye unaffected hai (live checks 17–25). |
| Missing event par `PUT` | 404 ka message ab "Event not found" hai. Pehle errorHandler ka "Resource not found" tha. Code `NOT_FOUND` same hai. | Nahi |
| CORS | Koi code change nahi. Preflight pehle se requested headers reflect karta hai, isliye `If-Match` allowed hai (live check 102). | Nahi |

**Naye error codes:**

| Code | HTTP | Kab aata hai |
|---|---|---|
| `EVENT_CODE_TAKEN` | 409 | Duplicate event code (race haarne wale ko bhi yahi milta hai) |
| `CAPACITY_BELOW_BOOKED` | 409 | `totalSeats` booked seats se kam |
| `EVENT_HAS_BOOKINGS` | 409 | Bookings wala event delete karna (cancelled bookings bhi count hoti hain) |
| `EVENT_HAS_BOOKED_SEATS` | 409 | Booked seats wala event unpublish karna |
| `EVENT_COMPLETED` | 409 | COMPLETED event reschedule karna |
| `INVALID_STATUS_TRANSITION` | 409 | Status rules todna (jaise DRAFT → COMPLETED) |
| `CONCURRENT_UPDATE` | 409 | 3 attempts ke baad bhi race |
| `OWNER_ROLE_INVALID` | 409 | Owner = USER |
| `USER_OWNS_EVENTS` | 409 | Events wale organizer ko USER banana |
| `LAST_ADMIN` | 409 | Akhri admin ko demote karna |
| `EMAIL_TAKEN` | 409 | Register par duplicate email (S7) |
| `BOOKING_ALREADY_CANCELLED` | 409 | Booking dobara cancel karna |
| `VERSION_MISMATCH` | 412 | Purana `If-Match`. Message: "The event was changed by someone else (it is now at version N); reload it and try again" |
| `NOT_EVENT_OWNER` | 403 | Kisi aur ka (visible) event manage karna |
| `CANNOT_CHANGE_OWN_ROLE` | 403 | Apna role badalna |

OpenAPI bhi update ho gaya hai (✅ diff mein, `phase4.openApiSpec` ke 6 tests ke saath):
- 4 naye paths, `owner`/`when` params, If-Match header aur 412.
- `version`/`ownerId` fields, `maxLength`, aur naye schemas.
- Allowed values usi constants se aate hain jo code use karta hai.

---

## 4. Feature details aur evidence

### 4.1 Ownership kahan check hoti hai

- **Rules** `config/eventRules.ts` mein pure functions hain: `canViewEvent(viewer, event)`, `assertCanManageEvent`,
  `eventListScope` aur `assertVersionMatches`.
- **Enforcement** repository ke transaction ke andar hota hai:
  - Har write pehle row padhta hai, phir `guard(current)` chalata hai: ownership → If-Match → time rules.
  - Uske baad likhta hai `updateMany({ where: { id, version } })`, yaani compare-and-swap.
  - Beech mein koi aur write aa jaaye to dobara padhkar guard phir chalta hai (3 attempts tak).
  - Isliye "check ke baad owner badal gaya" wali race possible nahi hai. Tests `racing.ts` se transaction ke andar
    ek concurrent write simulate karte hain.
- **Defence in depth:** route ke role guard ke alawa service bhi check karti hai.
  - USER `createEvent` kare → 403.
  - Non-admin `changeOwner` kare → 403.
  - Mutation testing ne dikhaya ki route guard ke peeche ye checks pehle untested the (P53/P54, §5.3).

### 4.2 Users aur roles

- `GET /api/users`: `id, name, email, role, createdAt`. `passwordHash` kabhi nahi aata (test + live check 2).
- `PUT /api/users/:id/role`:
  - Same role dobara bhejna no-op hai: 200, aur log entry nahi banti.
  - Last-admin aur owns-events checks transaction ke andar hote hain. Test: "even through the repository".
  - Har change `USER_ROLE_CHANGED` log karta hai, before → after ke saath.
- Live check 99: crowd ko ORGANIZER banaya, aur uske **purane token** se `owner=me` turant 200 aaya. Demote ke baad
  turant 403 (check 101).

### 4.3 Audit log

API entry ka shape (DB mein actor columns flat hain):

```json
{ "id": 27, "createdAt": "2026-…Z", "action": "EVENT_UPDATED",
  "entityType": "EVENT", "entityId": "…", "entityLabel": "BFN-27", "eventOwnerId": "…",
  "actor": { "id": "…", "email": "admin@example.com", "role": "ADMIN" },
  "before": { "ticketPrice": 49950, "totalSeats": 300, "dateTime": "2027-03-20T13:00:00.000Z" },
  "after":  { "ticketPrice": 54900, "totalSeats": 280, "dateTime": "2027-03-20T13:30:00.000Z" } }
```

- `eventOwnerId` us waqt ka owner hai. `EVENT_OWNER_CHANGED` ke liye ye **purana** owner hota hai, taaki purana owner
  apni history dekh sake.
- Dates ISO strings ke roop mein store hoti hain. `createdAt` service ke clock se aata hai, isliye tests
  deterministic hain.
- Order: `createdAt` desc, phir `id` desc. Same millisecond wali entries bhi stable order mein aati hain.

### 4.4 If-Match aur version

- Parser `utils/ifMatch.ts` mein hai (10 tests).
- Order **404 → 403 → 412 → rules** hai. Stranger ko 403 milta hai, 412 nahi, isliye version leak nahi hota.
- 412 par kuch nahi likha jaata (live checks 52–53, 65–66).
- Status change, add-seats, owner change aur delete: sab If-Match maante hain (checks 62–65).

### 4.5 `when` (Upcoming / Past / All)

- `upcoming` = `dateTime > now`. `past` = `dateTime ≤ now`.
- Ye status filter ke saath combine hota hai. Example: `when=past&status=COMPLETED` → DLC-26 (check 11).
- `GET /events` `when` ko ignore karta hai, kyunki wo pehle se upcoming list hai (check 13).

### 4.6 Edit guards (Phase 3 probe ke gaps)

Phase 3 delivery 2 ke live probe mein do cheezein 200 deti thi:
- COMPLETED event par add-seats;
- past `dateTime` ke saath `PUT`.

Dono ab band hain (checks 70, 72). Ek cheez jaan-boojh kar allow hai: started event ka *unchanged* past date dobara
bhejna (check 71). Phase 3 ka edit form sirf badle hue fields bhejta hai, phir bhi ye safe side hai.

---

## 5. Verification detail

### 5.1 Test inventory

| Suite | Files | Tests | Kya hai |
|---|---|---|---|
| `tests/phase4/` (shipped) | 9 | 126 | rules 27, eventRepository 25, eventService 20, controllers 17, ifMatch 10, users 8, auditLog 7, migration 6, openApiSpec 6 |
| `tests/harness/phase4.app.e2e` | 1 | 13 | Poora `createApp()`: organizer flows, If-Match, audit, roles (stand-ins par chalta hai, isliye ship nahi hota) |
| Phase 2 (shipped, regression) | 11 | 139 | 3 files updated (§6) |
| Phase 1 (shipped, regression) | 8 | 66 | 2 files updated (§6) |
| Phase 0 hardening (regression) | 6 | 49 | Unchanged |
| Harness Phase 0–2 (regression) | 5 | 33 | 1 file updated (§6) |
| **Total** | **40** | **426** | ✅ sab pass |

### 5.2 RED → GREEN

- **RED:** implementation se pehle saari 10 nayi files fail hui: 74 failed, 4 passed, 6 skipped (84 collected).
  - 5 files ke modules exist hi nahi karte the, isliye unke tests gine bhi nahi gaye.
  - Log: `harness/.tmp/p4-red-evidence.log`.
- **GREEN:** 426/426, tsc 0, ESLint 0.

### 5.3 Mutation testing (66/66 ✅)

17 files mein 66 bugs daale gaye: eventRules 18, eventRepository 14, eventService 8, auditLogRepository 6,
userRepository 4, eventController 3, aur 11 files mein 1–2. Har bug ek guard todta hai, tests chalte hain, phir file
restore hoti hai (md5 se verified).

**Pehla run: 61/66.** 5 survivors aur unka fix:

| Mutant | Kya toda | Kyun bach gaya | Fix |
|---|---|---|---|
| P36 | Delete ka CAS version ignore kare (guard abhi bhi check kare) | Sirf race mein dikhta hai | 2 naye race tests (`phase4.eventRepository`) |
| P53 | Service organizer ko owner change karne de | Route guard ne chhupa diya | Service-level test |
| P54 | Service USER ko event create karne de | Route guard ne chhupa diya | Service-level test |
| P60 | `when` search-filter schema tak pahunch jaaye | HTTP par invisible tha | `splitEventListQuery` ka unit test |
| P27 | Status CAS seats ignore kare | Phase 4 subset mein koi race test nahi tha | Koi naya test nahi. **Sirf full suite pakadti hai**, `[PHASE 4]` wale `phase2.eventRepository` unpublish race test se (ye test diff mein ship hota hai). |

Final: **66/66**. P27 sirf `MUTATE_SUITE=full` mode mein pakda jaata hai. Honest note: Phase 4 subset mein uska apna
test nahi hai.

### 5.4 Live HTTP e2e (104/104 ✅)

Real server: `serve-phase4-api.ts`, fresh SQLite, Phase 3 wala seed, aur organizer@example.com jise API se promote kiya.

| Section | Checks |
|---|---|
| Users aur roles | 6 |
| `?when=` | 7 |
| Backward compatibility (Phase 3 UI kis cheez par depend karta hai) | 12 |
| Organizers: sirf apne events | 18 |
| Owner change | 7 |
| If-Match | 19 |
| Edit guards aur limits | 10 |
| Audit log | 14 |
| Role management | 8 |
| CORS preflight + OpenAPI | 3 |

Log: `harness/.tmp/p4-live-e2e.log`.

### 5.5 Phase 3 UI on the Phase 4 API ✅

- Final delivery-2 build ko alag preview par chalaya (127.0.0.1:5174 → Phase 4 API). Aapka preview (5173 → Phase 2
  API) chhua nahi.
- **User smoke 19/19, admin smoke 17/17.** Smoke files mein koi assertion nahi badla. Sirf screenshots ka folder aur
  API URL env se aate hain.
- Koi console error, page error, failed request ya 5xx nahi.
- Delivered 24 Phase 3 screenshots unchanged hain (md5 24/24).
- Bonus: purane admin UI ke har action ki audit entry bani (#22–29):
  - BFN-27 created → published → draft → published → +50 seats;
  - updated (price 49950 → 54900, capacity 300 → 280, time 13:00Z → 13:30Z);
  - RTM-26 completed, phir BFN-27 deleted (full snapshot ke saath).

### 5.6 ⚠️ ORGANIZER + Phase 3 UI: ek gap mila (fix verified)

- Phase 3 UI sirf `USER | ADMIN` roles jaanta hai (`sessionStore.ts`, `isAuthUser`).
- Browser probe (`harness/scripts/phase3-ui-organizer-probe.py`) mein organizer ka behaviour:
  - Login ho jaata hai, aur events dekh sakta hai.
  - Par **koi bhi full page load** (reload, URL type karna, naya tab) session ko chupchaap delete kar deta hai, aur
    wo login page par pahunch jaata hai.
  - Naya tab kholne se **baaki tabs bhi logout** ho jaate hain.
  - Koi error nahi dikhta.
- USER aur ADMIN par koi asar nahi hai (19/19 + 17/17).
- **Fix 2 lines ka hai:** `Role` type mein aur `isAuthUser` mein `'ORGANIZER'` jodna.
  - Frontend ki scratch copy par verify kiya: tsc 0, ESLint clean, related tests 54/54, build OK.
  - Browser mein organizer reload aur tabs ke baad bhi logged in rehta hai. `/admin` par "Admins only" dikhta hai,
    jo delivery 2 tak sahi hai.
  - Delivered `frontend/` unchanged hai.
  - Snippet S9 mein hai. ❓ Abhi lagaun ya delivery 2 mein? (Q3)

### 5.7 Baaki checks

- ✅ **Typecheck:** Phase 4 src + tests, `@types/express` 4.17.25 aur 5.0.6 dono par 0 errors
  (`typecheck-express-types.sh phase4`).
- ✅ **Migration:**
  - Drift check → "No difference detected". Negative control (Phase 2 schema) → exit 2.
  - **Asli `prisma migrate deploy`** (`migrate-deploy-check-phase4.py`, 17/17) ek Phase 2 DB par chala jisme 4 users,
    3 events (PUBLISHED/DRAFT/COMPLETED), 3 bookings, ek idempotency key aur ek revoked token the:
    - sirf Phase 4 migration apply hui;
    - har purani row ka har column same raha;
    - events ko `ownerId NULL` aur `version 1` mila, aur `AuditLog` khaali rahi;
    - 5/5 migrations finished, `foreign_key_check` khaali, `integrity_check` ok, `migrate status` up to date;
    - deployed DB → schema diff: koi difference nahi;
    - owner delete karne par event unassigned hua, aur unknown `ownerId` ko FK ne refuse kiya.
- ✅ **`git apply`:**
  - Fresh tree par aapki 20 files rakhi, phir P0 → P1 → P2 → P4 lagaye. `--check` aur apply dono bina stderr ke chale.
  - Diff ki 37/37 files tested tree se identical hain, aur applied tree ki saari 80 src/test/prisma files bhi.
  - `git apply -R --check` clean hai.
  - Script: `harness/scripts/build-phase4-diff.py`.
- ✅ **Dependencies:** diff ki files stand-in modules se 21 symbols leti hain.
  - Unme se 19 (`Role`, `ROLES`, `AuthenticatedUser`, `Clock`, `runWithSqliteRetry`, `requireAuthenticatedUser`,
    schemas…) aapka P2 tree pehle se import karta hai, isliye aapki real files unhe export karti hain.
  - Sirf 2 naye hain: `ManageContext` aur `EventSearchOptions`, dono eventService se. Ye S4 mein hain, aur unke
    bina tsc ki error seedhe S4 ki taraf ishara karegi.

---

## 6. Pichhle deliverables par asar

- **5 shipped tests badle** (diff mein). Har change `[PHASE 4]` se marked hai:
  - `phase1.eventController`, `phase2.eventController`: service calls mein ab caller context
    (`{ actor }`) bhi jaata hai, isliye assertions update kiye.
  - `phase1.eventRepository`:
    - capacity wala 409 ab `CAPACITY_BELOW_BOOKED` code ke saath aata hai;
    - missing event ka `update` ab `NotFoundError` deta hai, Prisma ka P2025 nahi. Dono 404 hain.
  - `phase2.eventRepository`: unpublish race ab transaction ke andar simulate hoti hai (`racing.ts`). Status change
    ab read, write aur audit ek hi interactive transaction mein karta hai, jahan purana top-level proxy pahunch nahi
    sakta.
  - `phase2.rules`: `canViewEvent(role, status)` ab `canViewEvent(viewer, event)` hai, kyunki owner ko bhi apna
    draft dikhta hai.
- **Harness-only:** `phase0.db-races` ka duplicate-code race haarne wala ab 409 `EVENT_CODE_TAKEN` "Event code
  already exists" paata hai. Pehle errorHandler ka generic P2002 text tha.
- **Migration file:** Prisma output ke end mein ek khaali line thi, use hataya. SQL bilkul unchanged hai.
- **Harness scripts:**
  - Dono Phase 3 smokes ab `SMOKE_SHOTS_DIR` leti hain, aur admin smoke `SMOKE_API` bhi. Defaults same hain.
  - `typecheck-express-types.sh` ab phase argument leta hai (default `phase2`).
- P0, P1, P2 ke diffs, Phase 3 zip/diff aur screenshots: **unchanged**.

---

## 7. Jo abhi baaki hai (honest list)

- ❓ **Stand-ins:** eventService, eventSchemas, eventRoutes, authService, `types/domain` aur `Request.user`
  augmentation maine nahi dekhe. Snippets sirf stand-ins par verified hain. Ye files bhej dein to main exact diff
  bana dunga.
- ❓ **S6 route aur S7 `EMAIL_TAKEN`** ke liye koi shipped test nahi hai. Snippets mein curl checks diye hain.
- ⚠️ **ORGANIZER + Phase 3 UI** ka session gap (§5.6). Jab tak fix ya delivery 2 na aaye, kisi ko ORGANIZER na
  banayein.
- ⚠️ **Naye features ka UI abhi nahi hai.** Organizer screens, users/roles page, audit viewer, owner change, If-Match
  + 412 handling aur Upcoming/Past/All toggle delivery 2 mein aayenge. Tab tak ye sirf API/Swagger se use ho sakte hain.
  - Tab tak do admins ek hi field ek saath edit karein to last-write-wins hota hai. UI sirf badle hue fields bhejta
    hai, isliye ye sirf same field par hota hai.
- ⚠️ **Audit retention nahi hai.** Table hamesha badhegi. Har write par ek row, isliye chhoti hai, par policy chahiye.
- ⚠️ `role`, `status`, `action` par CHECK constraint nahi hai (SQLite strings). Audit wala open item abhi bhi hai.
- ⚠️ **F-07** (`connection_limit=1`) aur **F-12** (cancel 403 vs 404) abhi bhi open hain. **zod 4 upgrade** (P2 ka
  residual) bhi baaki hai.
- ⚠️ `Json` columns SQLite par `JSONB` bante hain. Postgres par jaana ho to migration dobara generate karni hogi.
- ❓ Sirf SQLite aur Chromium par test kiya.
- Pehle ke open questions abhi bhi khule hain: payments, image upload, SQLite vs Postgres, refund %, aur INR/IST only.

---

## 8. Harness re-run

Dekhein `harness/README.md` → "Phase 4". Short version:

```bash
cd audit/harness
npx prisma generate --schema prisma-phase4/schema.prisma < /dev/null
NODE_OPTIONS="--require $PWD/scripts/node20-polyfill.cjs" npx vitest run -c vitest.phase4.config.ts   # 426
npx tsc -p tsconfig.phase4.tests.json --noEmit && npx eslint phase4/src phase4/tests harness-types-phase4
python3 scripts/mutate-phase4.py 1 66 && MUTATE_SUITE=full python3 scripts/mutate-phase4.py P27   # 66/66
python3 scripts/migrate-deploy-check-phase4.py                                                   # 17/17
python3 scripts/build-phase4-diff.py                                                             # ALL OK
```

---

## 9. ❓ Aapse sawaal

1. **Defaults D1–D14 theek hain?** Khaas taur par:
   - D1: purane events unassigned rahein, ya pehle admin ko de doon?
   - D3: organizer bina approval ke publish/delete kar sake?
   - D8: `when` ka default "sab" rahe ya `upcoming`?
   - D9: If-Match abhi optional hai. Delivery 2 ke baad required kar doon?
2. **Audit retention:** hamesha rakhna hai, ya N din ke baad purge?
3. **ORGANIZER UI gap (§5.6):** 2-line frontend fix abhi alag patch ke roop mein doon, ya delivery 2 mein? Kya
   backend delivery 2 se pehle deploy hoga?
4. **Delivery 2 (UI) scope:** organizer dashboard ("My events"), admin ka users/roles page, audit log viewer, manage
   page par owner change, If-Match + 412 ("kisi aur ne badla, reload karein"), aur Upcoming/Past/All toggle. Ye
   theek hai? Kuch jodna ya hatana hai?
5. **Real stand-in files** (eventService, eventSchemas, eventRoutes, authService, `types/domain`, `Request.user`
   typing) bhej sakte hain? Unse exact diff ban jaayega.
6. **Pending:** Phase 3 delivery 2 ka Q1 ("defaults OK?") aur pichhle ⚠️ defaults. Ek line mein "sab OK" bhi chalega.
