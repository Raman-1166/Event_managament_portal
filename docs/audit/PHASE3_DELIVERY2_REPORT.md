# Phase 3: "The Marquee" UI, Implementation Report (Delivery 2: admin screens)

**Date:** 2026-12-21
**Base:** Delivery 1 ka frontend (`PHASE3_REPORT.md`) + aapka Phase 2 backend (`phase0` → `phase1` → `phase2` patches).
Stack wahi hai: React 19 · Vite 8 · Tailwind 4 · React Router 7 · Axios · RTL. **Koi nayi dependency nahi** (`package-lock.json` unchanged).

**Labels:**
- ✅ **Verified:** is sandbox mein run karke check kiya.
- ⚠️ **Inferred / decision:** reasoning se nikala, ya maine default se decision liya.
- ❓ **Unverified:** un files/environments par depend karta hai jo maine nahi dekhe.

---

## 0. TL;DR

Delivery 2 mein jo promise kiya tha, wo saari admin screens ban gayi hain: create/edit (description, imageUrl ke saath), status DRAFT/PUBLISHED/COMPLETED, add seats, aur status filter wali admin list. Har screen TDD se bani, aur real browser mein live Phase 2 API ke against check hui.

| # | Screen / flow | Status |
|---|---|---|
| 1 | Access: `/admin/*` sirf ADMIN ke liye. USER ko "Admins only" page milta hai aur koi admin request nahi jaati. "Admin" nav tab sirf ADMIN ko dikhta hai | ✅ tests · smoke |
| 2 | Admin list: har status aur har date ke events; status chips (All/Drafts/Published/Completed), name search, sort, pager (20/page), "Started: ready to mark as completed" flag | ✅ 9 + 5 tests · smoke |
| 3 | Create: 5 sections (Basics · Date and time (IST) · Tickets · Details · Visibility). Errors field par dikhte hain, aur server ke 409/400 bhi sahi field par | ✅ 12 + 18 + 9 tests · smoke |
| 4 | Edit: IST/rupees mein prefilled; **sirf badle hue fields** bheje jaate hain; "Nothing to save"; capacity booked seats se kam nahi ho sakti | ✅ tests · smoke |
| 5 | Manage page: Publish / Move back to draft / Mark as completed (confirm ke saath), Add seats, Delete (confirm ke saath). Jo action band hai, uska **reason** dikhta hai | ✅ 10 + 9 tests · smoke |
| 6 | Guest side: event detail par ADMIN ke liye "Admin view" bar, aur guest lists ab hamesha `status=PUBLISHED` maangti hain | ✅ 16 + 19 tests · smoke |

| Check | Result |
|---|---|
| Unit + integration tests (Vitest 5, RTL, MSW 3) | ✅ **206/206**, 21 files, stderr 0. Delivery 1 mein 135 the, yaani +71. TDD: pehle RED (8 spec files: 40 fail) |
| Mutation testing (16 jaan-boojh kar daale gaye bugs) | ✅ **16/16 killed**, 2 baar chala (refactor se pehle aur baad) |
| Coverage (V8) | ✅ statements 96.0% · branches 90.3% · functions 96.9% · lines 97.29%. Delivery 1: 94.87 / 88.25 / 95.91 / 96.21 |
| `tsc -b` · ESLint · Prettier | ✅ 0 · 0 · clean (3 naye ESLint warnings fix kiye, §5) |
| `npm audit` (prod + dev) | ✅ 0 vulnerabilities |
| Production build | ✅ JS 475.4 kB (**148.5 kB gzip**, +7.9 kB), CSS 43.5 kB (8.9 kB gzip) |
| Admin browser smoke (Chromium, production build, live API) | ✅ **17/17 steps**, har write API se cross-check, 0 console errors. 3 runs, aakhri final build par |
| Delivery-1 user smoke (regression) | ✅ 19/19 final build par |
| axe-core real Chromium mein, **color-contrast ke saath** | ✅ **92/92 audits, 0 violations** (48 naye: 12 admin states × light/dark × 1280/390 px) |
| Reflow (horizontal scroll) | ✅ 56/56 page×width pairs (28 naye) mein overflow 0. 320 px par 3 nav tabs: 78–124 px chaude, 44 px oonche |
| Date/time picker icons | ✅ 4/4 theme/OS combinations mein dikhte hain (ye delivery 1 ka bug tha, §5) |
| Zip clean-room | ✅ extract → `npm ci` → typecheck → lint → format → audit → build (bundle hash live build jaisa) → 206/206 |
| Delivery 1 → 2 patch | ✅ `git apply` se delivery-1 tree par lagaya, result byte-for-byte delivery-2 tree jaisa |

**Live preview** (isi sandbox mein): https://5173-ilpw62kh01dkdtozeqzyp.e2b.app
- **Admin:** `admin@example.com` / `admin-pass-1` → "Admin" tab
- **User:** `demo@example.com` / `demo-pass-1` (`/admin` par "Admins only" dikhega)
- **Seed (19 events):** 16 upcoming published, NYE-27 draft, **RTM-26 naya hai** (PUBLISHED, API start hone se ~2 ghante pehle shuru hua, 40 booked: "Mark as completed" try karne ke liye), aur DLC-26 completed.
- DB har API restart par fresh hota hai, to preview mein jo bhi change karein, bina dar ke karein.

---

## 1. Naye decisions jo maine default se liye (⚠️ please confirm)

Delivery 1 ke 15 decisions (`PHASE3_REPORT.md` §1) abhi bhi pending hain. Ye delivery 2 ke naye decisions hain:

| # | Decision | Kyun | Alternative |
|---|---|---|---|
| 1 | Naya event default **Draft** hota hai (form mein "Published" radio bhi hai) | Guests ke dekhne se pehle check karne ka mauka milta hai. Backend ka default PUBLISHED hai, lekin UI hamesha `status` bhejta hai | Default Published |
| 2 | **Delete** bhi banaya, jo promise nahi kiya tha. Inline confirm hai, aur focus "Keep event" par rehta hai. Booked seats hon to button nahi dikhta. Sirf cancelled bookings hon to backend ka 409 message dikhta hai | Galat draft hatane ka koi aur raasta nahi tha | Delete na rakhein |
| 3 | Publish aur Move back to draft **turant** ho jaate hain. Complete aur Delete **confirm** maangte hain | Pehle do wapas palte ja sakte hain; COMPLETED final hai aur delete permanent | Sab par confirm |
| 4 | Admin list mein **har status aur har date** ke events hain (no `dateFrom`), sort "Date: soonest first", 20 per page | Promise "status filter wali list" ka tha; past/completed bhi manage karne hote hain | ⚠️ Iska side-effect §9.1 mein hai: past events upar aate hain |
| 5 | Guest lists (`/`) **hamesha `status=PUBLISHED`** bhejti hain | ✅ Live: admin ko `GET /events` par drafts bhi milte the (17 vs 16). Ab admin "guest view" mein wahi dekhta hai jo guest dekhta hai; drafts sirf `/admin` mein | Admin ko guest list mein bhi drafts |
| 6 | Max lengths sirf **UI** mein hain: name 200, code 40, venue 200 | Backend schema mein koi max nahi hai | Backend `eventSchemas` mein `.max()` (recommend) |
| 7 | Event shuru hone ke baad (aur COMPLETED par) **Add seats chhupa** hai | Shuru ho chuke event par seats ka matlab nahi. ✅ Live: backend ise allow karta hai (200) | Backend mein bhi rule (§6) |
| 8 | Edit mein **badli hui** start date future mein honi chahiye (COMPLETED events ko chhod kar). Date na badle to check nahi hota | Galti se event past mein na chala jaaye. ✅ Live: backend past date allow karta hai (200) | Backend mein bhi rule (§6) |
| 9 | 409 errors **message text** se field par map hote hain ("Event code already exists" → Event code; "Capacity cannot be lower…" → Capacity). Message na mile to ek generic alert dikhta hai | Backend 409 ke liye sirf generic `CONFLICT` code deta hai | Backend specific codes de (`EVENT_CODE_TAKEN` etc.) |
| 10 | Admin guard sirf **UI** ka hai | Asli security backend role check hai (✅ P0–P2 harness tests). UI bas wo cheezein chhupata hai jo refuse ho jaati | — |
| 11 | Date + time **IST (venue time)** mein enter hote hain, device timezone kuch bhi ho; DST-safe conversion (America/New_York ke saath test) | Delivery 1 ka decision #6 hi; venues India mein hain | Device timezone |
| 12 | Price rupees mein (2 decimals tak, jaise 499.50) → integer paise, bina floating-point maths ke. Max ₹2,14,74,836.47 (Int32 paise), capacity max 10,00,000 | Backend ke P1 caps se match karta hai | Paise mein input |
| 13 | Create/edit/delete ke baad ek **flash notice** (history state se). Reload ya back par wapas nahi aata | Success dikhana zaroori hai, lekin URL saaf rehna chahiye | Query param (`?created=1`) |
| 14 | `/admin/events` → `/admin` redirect | Ek canonical list URL | Dono URLs par list |
| 15 | **Sirf preview:** seed mein RTM-26 joda (harness ka `serve-phase3-api.ts`) | "Mark as completed" live test karne ke liye ek started event chahiye tha | Aapke repo par asar nahi |

---

## 2. Repo mein kaise lagayein

```bash
# Option A: delivery 1 abhi repo mein nahi hai (repo root, P0 → P1 → P2 patches ke baad)
git mv frontend frontend-old
unzip audit/patches/phase3-frontend.zip     # -> frontend/ (113 files, node_modules/dist nahi)
cd frontend && nvm use 22 && npm ci && npm run dev

# Option B: delivery 1 pehle se commit hai (repo root se)
git apply --check audit/patches/phase3-delivery2.diff && git apply audit/patches/phase3-delivery2.diff
# delivery-1 files mein aapne khud change kiye hon to: git apply --3way …
cd frontend && npm test                      # dependencies same hain; npm ci dobara zaroori nahi
```

| File | Size | sha256 |
|---|---|---|
| `audit/patches/phase3-frontend.zip` (poora frontend, 113 files) | 198,578 B | `f366e03f78804991b052066164511c2840c412076d6e89d1751992a7b32e7a92` |
| `audit/patches/phase3-delivery2.diff` (delivery 1 → 2: 42 files, +3369/−57) | 156,225 B | `732ab17332695348b60dc253bccc808733b507ba0776e921274a869d3ba56916` |

- Delivery-1 zip (sha `03d96a20…abbe`) ab replace ho gaya hai. Zip deterministic hai: `harness/scripts/build-phase3-zip.py` dobara chalane par same bytes milte hain (✅ 2 builds compare kiye).
- **Backend:** koi change zaroori nahi. Lekin §6 ke recommendations dekhein.
- `format` scripts ab `.gitignore` bhi ignore karte hain (pehle `dist/` bhi check ho raha tha, §5).

---

## 3. Screens aur behaviour (evidence ke saath)

### 3.1 Access
- Routes: `RequireAuth` → `RequireAdmin` → `/admin`, `/admin/events/new`, `/admin/events/:id` (manage), `/admin/events/:id/edit`.
- USER ko h1 "Admins only" milta hai aur koi admin API call nahi hoti (✅ smoke step 1 ne requests record karke check kiya).
- Nav: ADMIN ko teesra tab "Admin" dikhta hai. Phone par teeno tabs barabar baante jaate hain.

### 3.2 Admin list (`/admin`)
- `GET /events/search {page, pageSize: 20, sort, name?, status?}`. State URL mein rehti hai (`?status=DRAFT&q=…`), to back/forward kaam karte hain.
- Har row: status badge, code, category, naam (manage page ka link), IST date, venue, price, "X of Y booked", "Edit".
- PUBLISHED event shuru ho chuka ho to row par "Started: ready to mark as completed" dikhta hai.
- ✅ Smoke: 19 events; chips 1 draft / 1 completed / 17 published; search + "Clear filters" (sort bana rehta hai).
- Screenshots: `13-admin-list-desktop.png`, `17-admin-list-dark-desktop.png`, `19-admin-list-mobile.png`.

### 3.3 Create (`/admin/events/new`)
- **Client validation:** submit par saare errors field ke neeche dikhte hain (`aria-describedby`), aur focus pehle error par jaata hai.
- **Server errors:**
  - `details[].path` wale 400 → apne field par.
  - 409 code taken → Event code field (focus ke saath).
  - Baaki errors → form ke upar ek alert.
- Double click se sirf ek request jaati hai.
- ✅ Smoke: "18:30 IST" → API mein `13:00Z`; ₹499.50 → `49950` paise; description ke paragraphs (`\n\n`) bache rehte hain.
- Screenshots: `14-admin-new-errors-desktop.png`, `21-admin-form-mobile.png`.

### 3.4 Edit (`/admin/events/:id/edit`)
- Form prefilled aata hai (IST date/time, rupees). Capacity ke hint mein booked seats dikhte hain.
- Sirf badle hue fields `PUT` hote hain. Kuch na badla ho to "Nothing to save: you haven't changed anything."
- Capacity booked seats se kam ho to request jaane se pehle hi error. Server ka 409 bhi usi field par aata hai.
- ✅ Smoke: price/capacity/time badle → API mein `54900`, `280`, `13:30Z`. IND-27 (114 booked) par capacity 100 refuse hui, aur API mein 120 hi raha.

### 3.5 Manage page (`/admin/events/:id`)
Har action `lib/eventAdmin.ts` ke rules se ya to offer hota hai, ya uska reason dikhta hai. Ye rules backend ke `eventRules` ko mirror karte hain:

| Card | Offer | Band ho to reason (examples) |
|---|---|---|
| Status | Publish event (DRAFT, abhi shuru nahi hua) · Move back to draft (PUBLISHED, 0 booked) · Mark as completed (PUBLISHED, shuru ho chuka; confirm "Not yet" / "Yes, mark as completed") | "It can't go back to draft while 114 seats are booked." · "You can mark it as completed once the event has started." · "Completed events are final…" |
| Seats | Add seats (1..max, "Up to 9,99,700 more.") | "Seats can't be added after the event has started." |
| Remove | Delete event (confirm "Keep event" / "Yes, delete event") | "Events with booked seats can't be deleted." |

- Har success notice par focus jaata hai.
- Server refuse kare to uska message alert mein dikhta hai, aur event dobara load hota hai (✅ CPL-27: sirf cancelled booking, phir bhi API ne delete roka; message dikha, kuch nahi gaya).
- "View as a guest" link event detail par le jaata hai.
- Screenshots: `15-admin-manage-desktop.png`, `16-admin-complete-confirm-desktop.png`, `18-admin-manage-dark-desktop.png`, `20-admin-manage-mobile.png`.

### 3.6 Guest side
- Event detail par ADMIN ko "Admin view" region dikhta hai: status ka matlab (jaise "Draft: guests can't see this event yet.") aur "Manage this event" link.
- Non-PUBLISHED event par booking panel "not open" dikhata hai.
- ✅ USER ko draft ka URL kholne par "Event not found" milta hai (API 404).

---

## 4. Verification detail

### Test inventory (206, sab ✅)

| File | Tests | File | Tests |
|---|---|---|---|
| `lib/eventQuery` | 19 (+1) | `lib/eventForm` | 18 (naya) |
| `pages/EventDetailPage` | 16 (+2) | `pages/admin/AdminEventFormPage` | 12 (naya) |
| `pages/EventsPage` | 14 (1 assert badla) | `pages/admin/AdminEventPage` | 10 (naya) |
| `api/client` | 14 | `pages/admin/AdminEventsPage` | 9 (naya) |
| `pages/LoginPage` | 13 | `lib/eventAdmin` | 9 (naya) |
| `components/AppLayout` | 11 | `lib/zonedTime` | 9 (+5) |
| `lib/format` | 11 | `lib/adminEventQuery` | 5 (naya) |
| `auth/sessionStore` | 10 | `lib/booking` · `lib/safeRedirect` | 4 · 4 |
| `pages/MyBookingsPage` | 9 | `lib/idempotency` · `pages/RouteErrorPage` | 2 · 1 |
| `pages/RegisterPage` | 6 | **Total** | **206** |

- **TDD:** specs pehle likhe. Implementation se pehle 8 spec files par run: 40 fail, 47 pass (pass hone wale zyaadatar purane tests the). Phir lib layer (80/80), phir pages.
- **Coverage:** naye files `components/admin` 100% lines, `pages/admin` 99.2%, `eventAdmin.ts` 100%, `eventForm.ts` 98.8%. (Coverage run refactor ke baad hua; uske baad sirf CSS aur ek className badla.)

### Mutation testing (`harness/scripts/mutate-phase3-admin.py`): 16/16 killed

| # | Bug jo daala gaya | Kitne tests fail |
|---|---|---|
| A1 | Guest list `status=PUBLISHED` bhejna band | 5 |
| A2 | `RequireAdmin` har role ko andar jaane de | 1 |
| A3 | "Admin" tab sabko dikhe | 1 |
| A4 | Timezone conversion mein offset ka sirf ek pass (DST bug) | 1 |
| A5 | Rupees → paise float maths se | 1 |
| A6 | Edit har field bheje | 5 |
| A7 | Capacity floor booked seats ignore kare | 2 |
| A8 | 409 field par map na ho | 2 |
| A9 | Double-submit guard hataya | 1 |
| A10 | Bookings ke saath bhi unpublish allowed | 2 |
| A11 | Start se pehle complete allowed | 2 |
| A12 | Flash notice history mein reh jaaye | 1 |
| A13 | Refusal ke baad refetch nahi | 1 |
| A14 | Complete bina confirm ke | 1 |
| A15 | Admin bar guests ko bhi dikhe | 1 |
| A16 | Admin list sirf upcoming maange | 7 |

### Browser checks (harness, real Chromium, production build + live API)
- **`phase3-admin-smoke.py`** (naya, 17 steps). Har write ke baad API se seedha padh kar check karta hai:
  1. USER → "Admins only"; admin login → list (19).
  2. Chips, search, Clear filters; guest list mein draft nahi.
  3. Create: errors → draft → API values; duplicate code → field.
  4. Publish → draft → publish; add 50 seats; edit + "Nothing to save".
  5. IND-27 rules; RTM-26 complete; draft ka "View as a guest"; CPL-27 delete refuse; Bastar Folk Night delete.
  6. Dark list/manage; mobile list/manage/form; USER → draft URL → "Event not found".
  - Sirf wahi 4xx allowed hain jo koi step jaan-boojh kar maangta hai (409 duplicate, 409 delete, 404 draft). Baaki koi bhi console error, failed request ya 5xx test fail karta hai.
- **`phase3-axe.py`**: 92 audits, 0 violations. Kuch nodes "contrast-unsure" aaye; unka contrast maine khud nikala (§7).
- **`phase3-widths.py`**: 14 screens × 4 widths = 56, overflow 0.
- **`phase3-picker-icons.py`** (naya): date/time icons light/dark × system/explicit, sab dikhte hain.
- **Screenshots** `audit/screenshots/phase3/`: 13–21 admin screens, 22 dark date/time crop (01–12 delivery 1 ke, final build se dobara bane).

---

## 5. Verification ke dauraan mile bugs (aur fixes)

| # | Kya mila | Kaise pakda | Fix |
|---|---|---|---|
| 1 | **Dark mode mein date/time picker icons gayab.** Delivery 1 se tha (events ke "More filters" date fields). `color-scheme: dark` pehle hi icon light kar deta hai, aur upar se humara `filter: invert(0.85)` use wapas dark kar deta tha | Dark form ka screenshot dekha. Icon area ki luminance range sirf 29–35 thi, filter hatane par 30–188 | Invert rules hataye. ✅ 4/4 combinations (spread 158–180). `phase3-picker-icons.py` regression check |
| 2 | **Sticky header focused field ko dhak deta tha** (WCAG 2.2 SC 2.4.11). Delivery 1 se tha aur site-wide tha | Playwright: Shift+Tab se upar wale field par focus → field top=0, header ke neeche (desktop 65 px, phone 114 px) | `scroll-padding-top` (phone 8rem, sm+ 5.5rem). ✅ Dono widths par field dikhta hai. Negative control: padding hatane par phir chhup jaata hai |
| 3 | 3 ESLint warnings (`react-refresh/only-export-components`): component files se helpers export ho rahe the | `npm run lint` | Helpers `.ts` files mein le gaya (`adminEventPath` → `lib/adminEventQuery.ts`, `fieldAria` → `ui/fieldStyles.ts`), aur unused `statusLabel` export hataya |
| 4 | `format:check` build ke `dist/` files bhi check kar raha tha | Prettier output | `--ignore-path .gitignore` joda (Prettier 3 multiple ignore files leta hai) |
| 5 | Delete button par `text-danger` class thi. Wo colour humari "text ke liye mana" list mein hai. Dikh nahi raha tha (Button ki apni class jeet rahi thi), phir bhi galat tha | Code review | Class hata di |
| 6 | Seed mein koi started PUBLISHED event nahi tha, to "Mark as completed" live test nahi ho sakta tha. Pehli baar time "4:27 am" aaya, jo ajeeb dikhta tha | Smoke likhte waqt / screenshot | RTM-26 joda, time aadhe ghante par round |

---

## 6. Backend contract: jo check kiya

| Rule | Backend (harness stand-in, ✅ live call) | UI |
|---|---|---|
| Started/COMPLETED event par add-seats | **200** (allow) | ⚠️ Chhupata hai (decision #7) |
| `PUT /events/:id` past `dateTime` ke saath | **200** (allow) | ⚠️ Badli hui date future mein honi chahiye (decision #8) |
| Past draft ko publish | 400 "Cannot publish an event that has already started" | Same rule, reason ke saath |
| Sirf cancelled booking wale event ka delete | 409 "Cannot delete an event that has existing bookings" | UI cancelled bookings dekh nahi sakta, to button dikhta hai; server ka message dikhata hai |
| Duplicate code | 409 → Event code field | ✅ |
| Capacity booked seats se kam | 409 → Capacity field | ✅ Client par bhi check |

- ❓ Aapki **real** `eventService.ts` / `eventSchemas.ts` kabhi share nahi hui. Upar ke results harness stand-ins par hain, jo `phase2-missing-files.md` ke snippets follow karte hain. Agar real 409 messages alag hain to field mapping generic alert par fall back karegi; message tab bhi dikhega.
- **Recommendation** (confirmed vulnerability nahi, kyunki dono admin-only actions hain): rows 1–2 ke UI rules backend mein bhi daalein, `name/code/venue` par `.max()` lagayein, aur 409s ke specific codes dein. Ye ek chhota backend patch hai; aap haan bolein to bana deta hoon.

---

## 7. Accessibility + contrast (WCAG 2.2 AA)

- axe 92/92, 0 violations. "Contrast-unsure" nodes maine khud nikale:
  - **Venue text** (`bgOverlap`): `elementsFromPoint` se check kiya, upar koi element nahi tha, yaani axe ka false positive. Asli contrast **5.94:1** light, **7.95:1** dark.
  - **Delete confirm:** title 14.50:1; "Yes, delete event" white on #B3261E 6.54:1; dark mode 8.02:1 aur 12.90:1. Sab humare niyam se upar (light ≥ 5.00, dark ≥ 6.16).
  - **Poster SVG text:** delivery 1 jaisa, component unchanged.
  - Delete step par 3 extra nodes: focus "Keep event" par jaane se page scroll hota hai aur sticky header heading ke upar aa jaata hai. Ye wahi elements hain jo scroll 0 par pass hote hain.
- **Focus:**
  - Submit par pehle error par.
  - Notices par.
  - Confirm steps mein safe option par ("Not yet", "Keep event").
  - Focus kabhi sticky header ke neeche nahi chhupta (§5 #2).
- **Semantics:**
  - Visibility ek `radiogroup` hai; status chips radios hain.
  - List summary ek `role=status` hai.
  - Confirm steps `role=group` hain, accessible name sawaal hi hai.
- **Targets:** main controls 44 px, chips/compact 40 px. 320 px par teeno nav tabs ≥ 78×44 px.

---

## 8. Pichhle deliverables par asar

- **Delivery-1 files:** 20 files badli (routes, nav, guards, event detail, eventQuery, zonedTime, kuch UI parts, fixtures, README, package.json scripts). Koi file delete nahi hui.
- **Guests ke liye behaviour change:** sirf itna ki guest list `status=PUBLISHED` bhejti hai. USER ke liye result same rehta hai, kyunki backend unhe pehle se sirf published deta tha.
- **Delivery 1 ke 2 bugs fix hue:** dark picker icons, aur focus obscured.
- **Backend patches (P0/P1/P2):** unchanged. Harness mein: seed + 4 nayi scripts + README section.
- `PHASE3_REPORT.md` §2 aur §9 mein is report ka pointer joda.

## 9. Jo abhi baaki hai (honest list)

1. ⚠️ **Admin list mein past events upar aate hain.** Sort "soonest first" hai aur list mein saari dates hain, to waqt ke saath page 1 purane events se bhar jaayega. **Proposal:** "When: Upcoming · Past · All" filter (default Upcoming, past newest-first). Ye chhota change hai, aap bolein to.
2. ⚠️ **Concurrency control nahi hai.** Do admins ek hi event edit karein to last write jeetta hai. Backend mein version/ETag nahi hai. Recommend: P4 mein `version` column + `If-Match`.
3. ⚠️ Admin code main bundle mein hai (+7.9 kB gzip guests ke liye bhi). `/admin` routes lazy-load ho sakte hain; optional.
4. ❓ Sirf Chromium test hua. Date/time inputs Safari/Firefox mein alag dikhte hain; real phones aur Lighthouse bhi nahi chalaye.
5. ❓ Real backend files unseen hain (§6).
6. Image upload nahi hai: sirf `imageUrl` (https). Ye P2 ka open question hai.
7. Admin actions ka audit log nahi hai (roadmap P4: Organizer + AuditLog).
8. **Pending decisions:**
   - Delivery 1 ke 15 ⚠️ aur upar ke naye 15 ⚠️.
   - Pichhle open questions: multi-organizer, payments, image upload, SQLite vs Postgres, cancel 403 vs 404.

## 10. Re-run

`audit/harness/README.md` → "Phase 3 UI". Do terminals: API (`serve-phase3-api.ts`) aur UI (`vite preview`). Phir:

```bash
cd audit/harness
python3 scripts/phase3-smoke.py          # 19 steps
python3 scripts/phase3-axe.py            # 92 audits (read-only)
python3 scripts/phase3-widths.py         # 56 checks (read-only)
python3 scripts/phase3-picker-icons.py   # 4 combos (read-only)
python3 scripts/phase3-admin-smoke.py    # 17 steps — data badalta hai: phir API restart karein
python3 scripts/mutate-phase3-admin.py   # ~4 min, 16/16 expected (API ki zaroorat nahi)
python3 scripts/build-phase3-zip.py      # zip deterministic dobara
```

Frontend ki apni checks `audit/frontend` mein: `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`.
