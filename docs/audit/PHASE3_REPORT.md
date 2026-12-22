# Phase 3: "The Marquee" UI, Implementation Report (Delivery 1: user screens)

**Date:** 2026-12-21
**Base:** aapka Phase 2 backend (`phase0` → `phase1` → `phase2` patches). Purana frontend kabhi share nahi hua tha, isliye naya
frontend scratch se banaya (aapka choice), usi stack par: React 19 · Vite 8 · Tailwind 4 · React Router 7 · Axios · RTL.

**Labels:**
- ✅ **Verified:** is sandbox mein run karke check kiya.
- ⚠️ **Inferred / decision:** reasoning se nikala, ya maine default se decision liya.
- ❓ **Unverified:** un files/environments par depend karta hai jo maine nahi dekhe.

---

## 0. TL;DR

Delivery 1 ki saari user screens ban gayi hain. Har screen TDD se bani hai, aur real Phase 2 API ke against real browser mein chal kar check hui hai:

| # | Screen / flow | Status |
|---|---|---|
| 1 | Login / Register (validation, server errors, `?next=` safe redirect, password reveal) | ✅ 19 tests · browser smoke |
| 2 | Events list: search, category chips, sort, "More filters" (venue · dates · ₹ min/max · include past), pager | ✅ 14 tests · smoke |
| 3 | Event detail: poster, description (plain text), seats bar, sold-out/started/ended states | ✅ 14 tests · smoke |
| 4 | Booking: ticket stepper (≤ 10 aur ≤ seats left), `Idempotency-Key`, inline confirmation | ✅ tests · smoke (header verified) |
| 5 | My bookings: upcoming vs past/cancelled, `cancellableUntil`, inline cancel confirm | ✅ 9 tests · smoke |
| 6 | App shell: auth guard, logout, theme (System/Light/Dark), skip link, 404, crash page | ✅ 12 tests · smoke |

| Check | Result |
|---|---|
| Unit + integration tests (Vitest 5, RTL, MSW 3) | ✅ **135/135**, 15 files, stderr 0. TDD: pehle 14/14 files RED |
| Coverage (V8) | ✅ statements 94.87% · branches 88.25% · functions 95.91% · lines 96.21% |
| `tsc -b` · ESLint (typescript-eslint, react-hooks 7, jsx-a11y) · Prettier | ✅ 0 · 0 · clean |
| `npm audit` (prod + dev) | ✅ 0 vulnerabilities |
| Production build | ✅ JS 442.2 kB (**140.6 kB gzip**), CSS 42.0 kB (8.7 kB gzip), fonts self-hosted |
| Real browser smoke (Chromium, production build, live Phase 2 API) | ✅ **19/19 steps**, 2 runs, 0 console errors / failed requests |
| axe-core in real Chromium, **color-contrast ke saath** | ✅ **44/44 audits, 0 violations** (11 screens/states × light/dark × 1280/390 px) |
| Reflow (horizontal scroll) | ✅ 28/28 page×width pairs (320/360/390/768 px) mein overflow 0 |
| Zip clean-room | ✅ extract → `npm ci` → typecheck → lint → build → 135/135 |

**Live preview** (isi sandbox mein): UI production build se serve ho raha hai, aur `/api` Phase 2 backend tak proxy hota hai.
- **Login:** `demo@example.com` / `demo-pass-1`
- **Seed data mein:**
  - 16 upcoming events (2 pages): ek sold-out (Classical Kathak Evening) aur do low-stock (6 aur 9 seats left).
  - Ek free event aur ek DRAFT (users ko nahi dikhta).
  - Demo user ki 4 bookings: cancellable, cutoff ke andar (cancel band), cancelled, aur completed past event.

---

## 1. Maine kaun se decisions default se liye (⚠️ please confirm)

| # | Decision | Kyun | Alternative |
|---|---|---|---|
| 1 | JWT `localStorage` (`marquee.session`) mein. Cross-tab sync hota hai, aur `exp` par session apne aap khatam ho jaata hai | Aapka backend sirf Bearer token deta hai | ⚠️ XSS token padh sakta hai. P5: httpOnly refresh cookie + memory access token + CSP |
| 2 | Booking ke baad **inline confirmation**: ref, total, "View my bookings" link (`/bookings#booking-<id>`, us card par focus) | Event page aur seats context mein rehte hain; "Book more" aasaan | Spec ke hisaab se booking ke baad seedha My bookings par navigate |
| 3 | Search text aur "More filters" **submit** par apply hote hain; chips aur sort turant. Har change page 1 par le jaata hai. "Clear filters" sort ko rakhta hai | Typing par request nahi jaati; URL shareable rehta hai | Debounced live search |
| 4 | Default **upcoming only**. Koi bhi filter `/events/search` par `dateFrom=now` ke saath jaata hai, jab tak From date ya "Include past" set na ho | `/events` upcoming deta hai, `/search` nahi. Dono ka result consistent rehta hai | Search mein past bhi by default |
| 5 | Page size 12, request timeout 15 s | 3-column grid; slow network par bhi clear error | 9/24; 30 s |
| 6 | Saare times **IST** mein (`VITE_EVENT_TIME_ZONE`), device timezone kuch bhi ho. Money en-IN format mein, 0 = "Free" | Venues India mein hain | Device timezone |
| 7 | `Idempotency-Key`: har attempt ka naya UUID v4. Outcome unknown ho (network error/timeout/5xx) to wahi key reuse hoti hai; definite answer ya ticket count badalne par nayi key | Lost response se double booking nahi hoti; refusal ke baad retry fresh hota hai | Har click par nayi key |
| 8 | Cancel ke liye inline step ("Keep booking" par default focus, phir "Yes, cancel booking"). Success par card server response se update hota hai; refusal par server ka message dikhta hai aur list reload hoti hai | Galti se cancel nahi hota; modal ki focus complexity bhi nahi | Modal dialog |
| 9 | Sirf **current** token ka 401 session khatam karta hai: login par "Your session expired" aur `?next=` milta hai. Logout ke baad `?next=` nahi | Purane token ki late 401 naye session ko logout nahi karegi | Har 401 par logout |
| 10 | Theme cycle System → Light → Dark (`marquee.theme`). Paint se pehle chalne wali script flash rokti hai | OS preference default hai | Sirf toggle |
| 11 | Data fetching ke liye apna `useQuery` (race-safe, `keepPreviousData`) | Kam dependencies; is scope ke liye kaafi | TanStack Query (admin mutations ke saath reconsider) |
| 12 | `imageUrl` na ho ya load fail ho to category palette + date wala **drawn SVG poster**. Cards par `alt=""` (date text mein already hai), detail par "Poster for …" | Seed/real data mein images optional hain | Generic placeholder image |
| 13 | Fonts self-hosted (Fraunces + Inter variable), Google Fonts call nahi | Privacy, CSP-friendly, offline dev | CDN fonts |
| 14 | Phone par header 2 rows mein: upar brand + actions, neeche nav tabs. Logout icon-only rehta hai, accessible name "Log out" | 390 px par header 76 px overflow kar raha tha (§5) | Hamburger menu |
| 15 | **Sirf preview ke liye:** API rate limit off, seed data, aur har restart par fresh DB | Preview mein saari requests proxy se 127.0.0.1 se aati hain, to ek hi bucket banta | Aapke repo par asar nahi |

---

## 2. Repo mein kaise lagayein

```bash
# repo root, P0 → P1 → P2 patches ke baad
git mv frontend frontend-old              # purana UI tab tak rakhein jab tak naya pasand na aaye
unzip audit/patches/phase3-frontend.zip   # -> frontend/  (91 files, node_modules/dist nahi)
cd frontend
nvm use 22                                # Node >= 22.12 zaroori (Vite 8 / Vitest 5 / jsdom 31)
npm ci
cp .env.example .env                      # defaults backend :4000 ke saath kaam karte hain
npm run dev                               # http://localhost:5173, /api -> :4000
```

- **Zip:** `audit/patches/phase3-frontend.zip`, 156,270 bytes, sha256 `03d96a20d677d4dcff91d16d496c3d1ddfeafae96b795f3384aba15b3773abbe`.
  - **Update (delivery 2):** zip ab admin screens ke saath replace ho gaya hai (113 files). Naya sha aur delivery 1 → 2 ka `git apply` patch: `PHASE3_DELIVERY2_REPORT.md` §2.
- **Backend:** Phase 3 ke liye koi change nahi chahiye. Production mein UI alag origin par ho to backend par `CORS_ORIGIN=<UI origin>` aur UI build par `VITE_API_BASE_URL=https://api…/api` set karein.
- `format` scripts aapke backend ki tarah `../.prettierignore` use karte hain.
- ⚠️ **Node versions:** frontend ko Node 22 chahiye, jabki backend sirf Node 20 par verify hua hai. CI mein frontend job Node 22 par chalayein (`npm ci → typecheck → lint → test → build`).
- ❓ Backend ko Node 22 par main ne nahi chalaya.

---

## 3. Screens aur behaviour (evidence ke saath)

### 3.1 Auth
- **Validation:** API call se pehle client-side validation hoti hai, aur focus pehli galti par jaata hai. Password ka 72-**byte** bcrypt limit check hota hai: characters nahi, UTF-8 bytes gine jaate hain (test: 37 × "é" = 74 bytes reject).
- **Server errors:** server ka message dikhta hai (401 "Invalid email or password"; 409 "already registered" email field par, "Log in" link ke saath). Server validation `details` matching fields par lagte hain.
- **Rate limit / network:** 429 aur network failure ke liye alag messages hain.
- **Redirect:** `?next=` sirf same-site path par jaata hai. `https://…`, `//…`, `/\…`, `\\…`, `/%2F%2F…` aur `javascript:` reject hote hain. Logged-in user login page se events par bhej diya jaata hai.
- ✅ Specs: `LoginPage` (13), `RegisterPage` (6), `safeRedirect` (4), `sessionStore` (10).
- ✅ Smoke: logged-out `/bookings` → `/login?next=%2Fbookings` → login → wapas `/bookings`.

### 3.2 Events list
- **State:** saara state URL mein hai (`?q=&category=&sort=&page=&venue=&from=&to=&min=&max=&past=`). Back/forward kaam karte hain, aur detail page ka "All events" link usi list par wapas laata hai.
- **Price filter:** rupees mein liya jaata hai aur paise mein bheja jaata hai. Ulta range reject hota hai.
- **Stale responses:** puraani, slow response kabhi nayi list ko overwrite nahi karti (test: "never shows results of an older, slower request").
- **Empty states:** "No events match" ke saath "Clear filters", "No upcoming events yet", aur khali page ke liye "Go to the first page".
- **New:** jab results hon tab bhi count ke paas **"Clear filters" link** dikhta hai (§5).
- ✅ `EventsPage` (14), `eventQuery` (18). Smoke: 12 cards "Showing 1–12 of 16", `?page=2` = 4 cards, "jazz" = 1, "Sports" = 3.

### 3.3 Event detail + booking
- **Description:** plain text mein dikhta hai (`<img onerror>` test se proof hai ki HTML render nahi hota).
- **Ticket stepper:** `min(10, seats left)` tak cap hota hai, total live update hota hai, aur double click par ek hi request jaati hai.
- **Retry policy:** unknown outcome par same key ke saath retry hota hai. Count badalne par, ya definitive refusal ke baad, nayi key banti hai; refusal par event bhi refresh hota hai.
- **Confirmation:** booking ref (8 chars), total, "View my bookings" aur "Book more tickets" dikhte hain. Seats bar refresh hota hai.
- **Layout:** phone par order hai poster → **booking panel** → description (§5). Desktop par panel sticky hai (smoke: 96 px par fixed).
- ✅ `EventDetailPage` (14), `idempotency` (2), `booking` (4).
- ✅ Smoke ne real request mein `Idempotency-Key` header (UUID) check kiya.

### 3.4 My bookings
- **Lists:** Upcoming aur "Past & cancelled" alag sections mein hain. Har card par date tile, status badge, ref aur total dikhte hain.
- **Cancellation:** `cancellableUntil` se pehle "Free cancellation until …" aur Cancel button dikhta hai; deadline ke baad "Cancellation closed on …" aur button nahi.
- **Server refusal:** message readable deadline ke saath dikhta hai (server ka ISO timestamp IST mein format hota hai), phir list reload hoti hai.
- **Hash link:** `#booking-<id>` wala card focus hota hai.
- ✅ `MyBookingsPage` (9). Smoke: cutoff ke andar wali booking par Cancel button nahi; cancel ke baad booking history mein.

### 3.5 Shell
- **Navigation:** guard, logout (local pehle, server revoke best-effort; server down ho tab bhi logout), current page `aria-current` se marked.
- **Focus:** navigation ke baad focus naye page ke heading par jaata hai.
- **Other:** skip link, theme persist hota hai, 404 page app shell ke andar dikhta hai.
- **Crash page:** render crash par standalone "Something went wrong" page dikhta hai, aur exception text kabhi nahi dikhta.
- ✅ `AppLayout` (11), `RouteErrorPage` (1): `errorElement` hata kar test fail karwaya, yaani mutation kill hua.

---

## 4. Verification detail

### Test inventory (135, sab ✅)

| File | Tests | File | Tests |
|---|---|---|---|
| `lib/eventQuery` | 18 | `pages/MyBookingsPage` | 9 |
| `pages/EventsPage` | 14 | `pages/RegisterPage` | 6 |
| `pages/EventDetailPage` | 14 | `lib/zonedTime` | 4 |
| `api/client` | 14 | `lib/safeRedirect` | 4 |
| `pages/LoginPage` | 13 | `lib/booking` | 4 |
| `components/AppLayout` | 11 | `lib/idempotency` | 2 |
| `lib/format` | 11 | `pages/RouteErrorPage` | 1 |
| `auth/sessionStore` | 10 | **Total** | **135** |

**Test setup:**
- Pages real route tree aur real providers ke saath render hote hain. Sirf network mock hota hai, MSW `onUnhandledFrame: 'error'` ke saath, to koi unexpected request test fail kar deti hai.
- Clock fixed hai: 2027-01-15 10:00 IST.
- **MSW strict mode ka proof:** ek throwaway test ne unmocked URL maanga. MSW ne `[MSW] Error: intercepted a request without a matching request handler` ke saath request reject ki, jabki wahi URL MSW ke bina live server se HTTP 404 deta hai. Yaani request network tak pahunchi hi nahi. Test baad mein hata diya.
- **Mutation checks:** do naye tests ko jaan-boojh kar todi gayi code par chala kar fail hote dekha:
  - Detail page ka purana order (description pehle) → layout test fail.
  - `errorElement` hataya → crash-page test fail.

### Browser checks (harness, real Chromium, production build + live API)
- **`phase3-smoke.py`** — 19 steps:
  1. **Auth:** guard redirect, validation + 401 message, `?next=` return.
  2. **Events list:** list/pager, search, clear, chips.
  3. **Detail + booking:** "All events" back-link, detail, sticky panel, booking + header, confirmation.
  4. **My bookings:** hash focus, cutoff, cancel flow.
  5. **Shell:** dark theme reload ke baad bhi, 404.
  6. **Mobile + logout:** 390 px flow, logout.
- **Console:** saare console errors fail mane jaate hain. Sirf ek allowed hai: jaan-boojh kar galat password wala 401, aur wo bhi sirf `/api/auth/login` par.
- **`phase3-axe.py`** — sabhi WCAG 2.0/2.1/2.2 A+AA rules, color-contrast ke saath: 44/44 audits, 0 violations.
  - Jahan axe background compute nahi kar paya (gradient/SVG poster/card ka full-size link overlay), wahan contrast manually nikala (§6).
- **`phase3-widths.py`** — 7 screens × 4 widths par overflow 0. Phone header 114 px, tablet/desktop 65 px.
- **Screenshots** in `audit/screenshots/phase3/` (12, plus 2 crops): login, events, detail, booked, bookings, cancel step, dark list/detail, mobile login/list/sold-out/bookings.

---

## 5. Verification ke dauraan mile bugs (aur fixes)

| # | Kya mila | Kaise pakda | Fix |
|---|---|---|---|
| 1 | Vitest mein `react-router/dom` ka CJS build `require('react-router')` karta hai, jo Node 22 par ESM build mein resolve hota hai. Do router contexts ban jaate hain, aur har page test "useNavigate() … outside a Router" se fail hota tha | Pehla green run | Sirf test helper mein `RouterProvider` `react-router` se import. Browser bundle par asar nahi (smoke ✅) |
| 2 | MSW 3 ne `onUnhandledRequest` ka naam `onUnhandledFrame` kar diya. Purana option **chupchaap** `'warn'` par chala jaata tha, to unmocked requests test fail nahi karti thi | Green phase | Rename kiya; strictness ka proof §4 mein |
| 3 | react-hooks v7 `refs` rule: ek object mein grouped refs (`ref={refs.x}`) ko rule "render ke dauraan ref access" maanta hai | ESLint | 5 jagah: har field ka apna `useRef` |
| 4 | `EventsPage` spec ka ek MSW mock galat tha (test ki galti, app ki nahi) | Green phase | Mock theek kiya |
| 4a | Failed reload par `useQuery` pichhla achha data nahi rakhta tha | Green phase | Same key ke liye last good data rakhta hai; page decide karta hai dikhana hai ya nahi |
| 4b | jsdom mein canvas nahi hai, to axe ka probe "Not implemented" log karta tha | Test stderr | `test/setup.ts` mein canvas stub. Ab stderr 0 |
| 5 | **390 px par header 76 px overflow** | Browser width check | Phone par 2-row header (§1 #14). 320 px tak 0 overflow |
| 6 | Search ke results aane ke baad use clear karne ka tareeka nahi tha (sirf empty state mein button tha) | Smoke | Count ke paas "Clear filters" link (live region ke bahar). Naya test |
| 7 | Phone par booking panel poster + description ke **neeche** tha | Screenshot review | DOM order poster → panel → description; desktop grid same. Naya test + mutation check |
| 8 | Disabled pager ("Previous" page 1 par) `opacity-50` = **2.12:1** light / **2.91:1** dark | Real-browser axe | Dashed outline + muted text (≥ 5.9:1). axe 0 |
| 9 | Crash page par 0% coverage | Coverage report | Real route tree + crashing child wala test |
| 10 | Sandbox mein Vite **dev server** load par module requests atka deta tha (2 vCPU, load avg ~7.5, FUSE workspace) | Smoke timeouts | Preview ab production build (`vite preview`) se: tez aur production jaisa. App bug nahi |

---

## 6. Accessibility + contrast (WCAG 2.2 AA)

**Built-in a11y behaviour:**
- Skip link. Navigation ke baad focus naye page ke heading par jaata hai.
- Field errors `aria-describedby` se jude hain, aur submit par focus pehli galti par jaata hai, to screen reader error padhta hai.
- Live region list counts announce karta hai.
- Target sizes: main controls 44 px, compact 40 px, inline links 24 px.
- `prefers-reduced-motion` ka dhyan rakha gaya hai, aur 320 px tak reflow hota hai.

| Pair (text/UI on background) | Light | Dark | Need |
|---|---|---|---|
| ink on bg / surface | 16.00 / 17.10 | 15.77 / 14.38 | 4.5 |
| muted on bg / surface / sunken | 5.94 / 6.35 / 5.50 | 7.95 / 7.25 / 6.57 | 4.5 |
| accent-ink (links, focus ring) on bg / surface | 5.58 / 5.97 | 7.59 / 6.93 | 4.5 (ring 3) |
| primary button text (hover) | 5.69 (6.93) | 7.59 (8.97) | 4.5 |
| danger button text (hover) | 6.54 (7.97) | 8.02 (9.56) | 4.5 |
| badges: success / warning / danger / accent on soft | 5.05 / 5.56 / 5.54 / 5.00 | 7.00 / 7.25 / 6.56 / 6.16 | 4.5 |
| control borders (field) on surface / bg | 3.76 / 3.52 | 3.99 / 4.38 | 3 (1.4.11) |
| auth panel `#1F1B18`: text / accent / soft / muted | 16.00 / 7.08 / 13.20 / 7.41 | same | 4.5 |
| poster date text (worst gradient spot) / icons | ≥ 5.96 / ≥ 4.02 | same | 3 (large) / decorative |

**Rejected colours:**
- `#D6482B` on cream = 4.08:1, aur white on `#E8603F` = 3.40:1. Isliye ye dono sirf decorative accents hain.
- Dark surface par `#B93A1F` = 2.94:1. Isliye dark mode mein buttons light fill + dark text hain.

✅ Upar ke numbers `src/index.css` ke actual tokens se compute kiye. Rendered pages par axe (Chromium) ne bhi 0 contrast violations diye.

❓ Screen readers (NVDA/VoiceOver/TalkBack) se manual testing nahi hui. Abhi tak sirf axe aur role-based tests hain.

---

## 7. Toolchain flags

- ⚠️ **Node ≥ 22.12** frontend ke liye (Vite 8, Vitest 5, jsdom 31). Backend Node 20 par hai, to CI mein 2 Node versions lagenge, ya backend ko 22 par le jaayein ❓.
- ⚠️ **ESLint 9.39.5 EOL hai** (npm "no longer supported" warning deta hai), kyunki `eslint-plugin-jsx-a11y` 6.10.2 abhi ESLint 10 support nahi karta. Jab support aaye, upgrade karein.
- ⚠️ **React Router 7.18.8**, 8.5.5 nahi. Aapne v7 bola tha, aur v8 ko Node ≥ 22.22 chahiye.
- ⚠️ **TypeScript ~5.9.3** pinned hai, kyunki TS 7.1 `typescript-eslint` ki peer range (< 6.1) se bahar hai.

---

## 8. Pichhle deliverables par asar

- Backend patches (P0/P1/P2) aur reports unchanged hain. Phase 3 ne backend ki koi file nahi chhui.
- `phase1-missing-files.md` S7 aur `phase2-missing-files.md` S9 purane frontend ke snippets the. Agar naya frontend lete hain to unki zaroorat nahi.

## 9. Jo abhi baaki hai (honest list)

1. ✅ **Delivery 2 (admin screens):** ho gaya. Dekhein `PHASE3_DELIVERY2_REPORT.md`.
2. ❓ **Contract risk:** real `eventService`/`bookingService`/routes/schemas ab bhi unseen hain. UI harness ke Phase 2 stand-ins ke against verify hua hai. Response shape alag ho to `src/api/types.ts` adjust karna hoga.
3. ❓ Sirf Chromium test hua. Firefox, Safari aur real phones par test nahi hua; Lighthouse bhi nahi chalaya.
4. ❓ Purane frontend mein spec ke bahar koi feature tha to wo is list mein nahi hai.
5. Phase 1/2 ke ⚠️ decisions aur open questions abhi bhi pending hain:
   - multi-organizer
   - payments
   - image upload
   - SQLite vs Postgres
   - cancel 403 vs 404

## 10. Re-run

`audit/harness/README.md` → "Phase 3 UI" section mein do terminals hain:
- API: `serve-phase3-api.ts`
- UI: `vite preview`

Phir `phase3-smoke.py`, `phase3-axe.py` aur `phase3-widths.py` chalayein. Frontend ki apni checks `audit/frontend` mein chalti hain: `npm run typecheck && npm run lint && npm test && npm run build`.
