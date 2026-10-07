# Center Operations Redesign — Design Spec

Date: 2026-10-07 · Status: approved in brainstorming, pending spec review

## 1. Intent

**Goal (stated):** run one real ELT center well. Friction exists in all four daily workflows: fees & payments, attendance, student onboarding, communication.
**Devices (stated):** admins on desktop at the front desk; faculty and students on phones.
**Constraints (assumed, confirmed):** stay on Cloudflare Pages + D1, zero runtime dependencies, no build step; keep the 11-course ELT catalog and the roles super admin / admin / faculty / student. Fix all P0/P1 audit findings as part of this work.
**Final deliverable (stated):** screenshots of key screens and a technically detailed README rewrite.

**Success criteria**
- No stored-XSS path: no untrusted string reaches `innerHTML`; CSP `script-src` has no `'unsafe-inline'`.
- A student's balance has exactly one source of truth (the ledger) and every change has an author and timestamp.
- Faculty can mark a class's attendance on a phone in ~10 seconds.
- Approving a signup and fully setting the student up (courses, faculty, schedule, plan) is one dialog.
- `npm run check` and `npm run test:e2e` pass repeatedly on a fresh DB.

## 2. Data & backend

### 2.1 Ledger (migration `0014_ledger.sql`)
`payments` becomes the append-only ledger. Added columns:

| column | type | notes |
|---|---|---|
| `kind` | TEXT NOT NULL DEFAULT 'payment' | CHECK IN ('payment','discount','refund','correction') |
| `method` | TEXT DEFAULT '' | e.g. cash, bkash, bank; free text from a UI select |
| `note` | TEXT DEFAULT '' | max 500 chars, enforced in API |
| `recorded_by` | TEXT DEFAULT '' | user id of staff member |
| `corrects_id` | TEXT DEFAULT '' | for `correction` rows: the row being corrected |

Rules:
- Rows are never updated or deleted. Mistakes are fixed by a `correction` row (signed amount) optionally linked via `corrects_id`.
- `amount` is a positive integer for `payment`, `discount`, `refund`; signed for `correction`.
- **Fees charged** live in a new column `users.fees_charged`. Today `users.total_due` holds the *remaining balance* (the old UI recalculated it as fee − paid − discount), not the fee, so it can't be reused. Backfill: `fees_charged = total_due + total_paid + discount`. New students get `totalCourseFee(courses)`, which is recomputed only when their course list changes.
- **Balance due** = `fees_charged` − Σpayment − Σdiscount + Σrefund − Σcorrection, computed in SQL. A positive correction reduces the balance.
- **`users.discount` schema gap:** this column was only ever created by runtime `ensureColumns`. It is added to `0001_init.sql` so fresh installs have it; existing databases already have it from runtime code, and wrangler does not re-run applied migrations. A new migration cannot add it, because `ADD COLUMN` would fail on databases that already have it.
- Existing rows get `kind='payment'`.
- **Backfill:** for each student, insert a `discount` row for the legacy discount and a `payment` row for `total_paid − Σ(existing payments)` (a `refund` row if negative), so the post-migration balance equals the pre-migration `total_due` (which already was the remaining balance).
- **Corrections** that point at a payment/refund (`corrects_id`) adjust *paid* and *collected*; at a discount, *discount*; unlinked corrections are fee adjustments.
- **Plans cover the whole fee** (installment status is derived from all credit).
- `users.total_paid` and `users.discount` are no longer written or read. Columns are left in place.
- Installments remain the schedule (amount + due date). Paid/overdue status is derived: walk installments by due date, allocating the ledger's net paid total; an unallocated installment past its due date is overdue. The stored `status` column is ignored.

API: `GET /api/students/:id/ledger`, `POST /api/students/:id/ledger` (admin), body `{kind, amount, method, note, correctsId?}`. The `totalPaid`/`discount` fields are removed from `PATCH /api/students/:id`.

### 2.2 Single course catalog
`data/courses.json` (moved from `js/app-data.js`, same fields). The API imports it (`import COURSES from '../../data/courses.json'`; Pages Functions bundle JSON). The UI fetches `/data/courses.json` once at startup via `js/core/catalog.js`. Both `COURSES` copies are deleted.

### 2.3 Backend modules
```
functions/api/[[path]].js    route table + dispatcher
functions/_lib/http.js       json, error, httpError, readJson, cookies, enforceSameOrigin
functions/_lib/auth.js       sessions, PBKDF2, rate limits, requireUser, super-admin check
functions/_lib/students.js   signup, create/update/approve, profile
functions/_lib/money.js      ledger, installments, balances
functions/_lib/attendance.js
functions/_lib/comms.js      notifications, announcements, calendar, services
functions/_lib/time.js       center-timezone date helpers
```
Verify during phase 2 that Pages does not route `functions/_lib/*`; fall back to `functions/api/_lib/` if it does.

Route table entries: `[method, pattern, handler, roles]`, where `pattern` supports `:param`, and `roles` is `'public'`, an array of roles, or `'super'`. The dispatcher enforces roles before calling a handler. An entry with no `roles` causes a startup error, and a unit test asserts every route has them. Handlers keep their own row-level checks (faculty → assigned students only).

### 2.4 Runtime DDL removal
Delete every `ensure*Table` / `ensureColumns` call. `0014` (plus a separate `0015` if cleaner) does `CREATE TABLE IF NOT EXISTS` for `site_settings`, `rate_limits`, `audit_logs`, `other_services`, `academic_calendar`, `attendance_records` and their indexes, which is safe where they already exist. The only runtime-only column (`users.discount`) is made obsolete by the ledger.

Housekeeping: on each successful login, `DELETE FROM sessions WHERE expires_at < ?` and `DELETE FROM rate_limits WHERE reset_at < ?`.

### 2.5 Bug fixes folded in
- Session expiry: compare against a bound `new Date().toISOString()`, not `CURRENT_TIMESTAMP`.
- `createStudent` duplicate email → 409 (pre-check, same as signup).
- `updateStudent` is a true partial update: omitted fields keep existing values.
- Signup stores all selected `courses` and charges `totalCourseFee(courseIds)`.
- Validate enums server-side (`status`, installment fields, notification audience).
- Attendance "today" uses `CENTER_TZ` (env var, default `Asia/Dhaka`) via `Intl.DateTimeFormat`, on both client and server.
- Super-admin claim: signup with `SUPER_ADMIN_EMAIL` is allowed only while no admin exists, and setup docs warn to register it immediately after deploy.

## 3. UI architecture

- **`js/core/dom.js`**: `h(tag, attrs, ...children)`. Children that are strings become text nodes. `href`/`src` go through `safeExternalUrl`/`safeMediaUrl`. Event attributes (`on*`) are rejected. `innerHTML` is used only as `''` to clear.
- **Event delegation**: elements carry `data-action="name"` plus `data-*` args, and one click/submit listener per page dispatches to an actions map. No inline `onclick`, no global handler functions.
- **CSP**: remove `'unsafe-inline'` from `script-src` in `_headers`. `style-src 'unsafe-inline'` stays only until phase 6 removes the inline styles, then it is removed too.
- **ES modules, no build**:
  ```
  js/core/    dom.js api.js catalog.js format.js
  js/admin/   main.js desk.js students.js money.js attendance.js comms.js settings.js
  js/student/ main.js
  js/auth.js  (login/signup page, converted to a module)
  ```
  `js/app-data.js`, `js/admin-dashboard.js` and `js/student-dashboard.js` are deleted once their parts are moved.
- **Styles**: one `:root` token block in `styles/main.css` (color, spacing scale, radius, type scale), plus component classes `.card .stack .row .badge .btn .table .field .toast`. All `style="..."` attributes are removed. No dark mode.
- **Native elements**: `<dialog>` for all modals, real `<button>`/`<label>`, native validation attributes. Server field errors are shown inline, and one toast helper handles success messages.
- **Responsive**: admin sidebar layout at ≥1024 px. Faculty and student screens are mobile-first. Tables become stacked cards below 640 px.
- **Caching**: `/js/*`, `/styles/*`, `/data/*` → `Cache-Control: no-cache` (ETag revalidation). `sw.js` uses network-first for these.

## 4. Screens & workflows

### 4.1 Admin
Navigation: **Desk · Students · Money · Communication · Settings** (super-admin tools live inside Settings, visible only to the super admin).

**Desk**: student search (name / ID / phone / email), plus "+ Add". Three cards: Pending approval (→ Review), Dues today/overdue (→ Record payment), Attendance today (classes marked / not marked). Below them, a recent activity feed from `audit_logs`.

**Student profile**: header (name, ID, courses, faculty, schedule, balance). Actions: Record payment, Discount, Message. Tabs: Overview · Ledger (running balance, author per row, "Correct this…") · Plan (installments with derived status) · Attendance.

**Record payment dialog**: amount, method, note; shows balance before → after. On success it offers **Print receipt**, a print stylesheet on a receipt view (center name, student, amount, method, date, recorded by, new balance).

**Review (onboarding) dialog**: confirm courses, assign faculty, class days/time pre-filled from the course's `defaultSchedule`, optional "split fee into N installments" starting on a chosen date. Approve applies everything in one request. "Add student" uses the same form, creating an active student directly.

### 4.2 Faculty (phone-first)
**Today**: the faculty member's classes for the current day in `CENTER_TZ`. A class is a (course, class_time) group of assigned students whose `class_days` include today. Each class shows marked/unmarked status. A warning lists students with ≥3 absences in the last 14 days.
Ceiling: grouping is derived, not stored. Introduce a `batches` table if rooms, terms or co-teachers are needed.

**Roster**: all students default to Present. Large P / A / L buttons per row, a sticky Save button. Saving is one `POST /api/attendance`.

Faculty also get Students (assigned only, read-only profile) and Compose (to their own students).

### 4.3 Student (phone-first)
Home: next class, balance due plus next installment date (→ ledger history), attendance % this month, Notices (unread count), Calendar, Services.

### 4.4 Center details
`data/center.json` holds `{ name, address, email, phone, whatsapp }`. It drives the student Contact card, the maintenance page and printed receipts. No contact details are hard-coded in HTML.

### 4.5 Communication
**Compose** with audience: All (admin) · Course (admin, new `target_type='course'` + `target_course_id`) · My students (faculty) · One student. Optional image via `safeMediaUrl`. Announcements (promo banners) stay a separate list under Communication. Unread state stays in per-device localStorage.

## 5. Delivery phases
Built in one session on branch `redesign/center-operations`. Phase 1 is a minimal hotfix commit on the existing UI that can be cherry-picked to `main` immediately. Later phases replace that UI, so they ship together when the branch is merged.
1. **Security**: `dom.js` with delegation on all currently vulnerable renders, the super-admin claim guard, CSP without script `'unsafe-inline'`.
2. **Backend**: module split, route table, migrations `0014`/`0015`, runtime DDL removal, §2.5 fixes.
3. **Money**: ledger API and UI, student profile, receipt, derived installment status.
4. **Attendance**: faculty Today, roster, absence warning.
5. **Onboarding & communication**: Review dialog, Compose with Course audience, student home.
6. **Styles & desk**: tokens, inline style removal, 5-item navigation, Desk view, drop `style-src 'unsafe-inline'`.
7. **README**: seed demo data. Screenshots at 1440 px (Desk, Student profile + ledger, Record payment dialog) and 390 px (Faculty roster, Student home). Rewrite the README with architecture diagram, data model and ledger rules, route/permission table, security model, migrations and rollback, local dev, testing, deployment and configuration.

## 6. Data migration & rollback
1. `wrangler d1 export loomis_lms --remote --output backup-<date>.sql`.
2. Apply `0014`/`0015` (additive only, plus backfill rows).
3. Run the verification query: for every student, ledger balance = `total_due − total_paid − discount` from before the migration. Any mismatch → restore from the export and investigate.
4. Old columns stay in place. Dropping them is future work.

## 7. Testing
- `npm run check`: syntax check all modules, apply **all** migrations to a temporary SQLite DB, HTML parse, then run `scripts/test-*.mjs`.
- Unit scripts (plain `node:assert`, no framework): ledger balance arithmetic and installment allocation, route table completeness and role enforcement, `CENTER_TZ` date boundaries, session expiry boundary.
- E2E (`scripts/e2e-test.mjs`): runs on a fresh `--persist-to` temp dir with unique emails, so it is repeatable. New cases: XSS payload in signup name is returned as plain text and rendered as text; ledger balance after payment → correction → refund; faculty blocked from another faculty's student; duplicate email → 409; expired session rejected.
- Per phase: manual browser pass at 1440 px and 390 px.

## 8. Out of scope
Dark mode, `batches` table, server-side read receipts, multi-tenancy, dropping legacy columns, email/SMS delivery, online payment gateways.
