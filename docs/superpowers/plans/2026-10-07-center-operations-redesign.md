# Center Operations Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild Loomis LMS around one center's daily workflows (fees ledger, phone attendance, one-dialog onboarding, targeted communication) and remove the XSS and money-drift bug classes at their root.

**Architecture:** Same platform: static pages + one Cloudflare Pages Function + D1. The backend splits into `functions/_lib/*` modules behind a role-checked route table. The frontend becomes native ES modules that build DOM with `h()` (no HTML strings) and handle clicks via `data-action` delegation, with one token-based stylesheet.

**Tech Stack:** Vanilla JS (ES2022 modules), Cloudflare Pages Functions, D1 (SQLite), wrangler 4, `node:assert` + `node:sqlite` for tests, Playwright (MCP) for browser checks and screenshots.

**Spec:** `docs/superpowers/specs/2026-10-07-center-operations-redesign-design.md`

## Global Constraints

- Zero runtime dependencies, no build step. `wrangler` stays the only devDependency.
- Node ≥ 20 for scripts. Tests use `node:assert/strict` only (no framework).
- No `innerHTML` assignment except `el.replaceChildren()` / clearing. No `onclick=`/`on*=` attributes anywhere in HTML or JS output.
- CSP `script-src 'self'` (no `'unsafe-inline'`) by the end of the branch.
- Money is integer BDT (`৳`). Ledger rows are never updated or deleted.
- Dates for "today" use `CENTER_TZ` (default `Asia/Dhaka`).
- `SUPER_ADMIN_EMAIL` fails closed (unset ⇒ no super admin).
- Do not push, deploy, or run `--remote` D1 commands.

## Review Focus

1. **Existing production balances after migration.** Every student's balance must equal the old `total_due` exactly → Task 3 migration test asserts this on legacy-shaped rows, including a student with discount and no payment rows.
2. **Overpayment / negative balance.** A payment larger than the balance → API rejects payments that would push the balance below 0 unless `kind='correction'`. Task 5 test.
3. **Midnight in Dhaka (00:00–06:00 local = previous UTC day).** Attendance "today" must be the Dhaka date → Task 6 test with a fixed instant `2026-10-07T19:30:00Z` ⇒ `2026-10-08`.
4. **Hostile strings in every user-writable field** (name, notification title/body/imageUrl, service url/name/desc, calendar title/desc) → Task 8 lint test plus a Task 15 e2e that round-trips `<img src=x onerror=alert(1)>` and a browser check that it renders as text.
5. **Faculty reaching other faculty's students** through ledger, attendance, profile or messaging endpoints → Task 4/5 e2e cases expect 403.

---

### Task 1: Hotfix on the existing UI (cherry-pickable)

**Files:** Modify `js/admin-dashboard.js`, `js/student-dashboard.js`, `functions/api/[[path]].js`

- [ ] Wrap every unescaped interpolation found in the audit with `escapeHtml()`. URLs go through `safeExternalUrl` / `safeMediaUrl` (admin 151–152, 319–322, 358–359, 600–601, 654, 972–978, 1109–1112; student 280–283, 305–307, 523–545, 616–618).
- [ ] `requireUser`: replace `sessions.expires_at > CURRENT_TIMESTAMP` with `> ?` bound to `new Date().toISOString()`.
- [ ] Signup: if `isSuperAdminEmail(email)` and an admin already exists → 403 "Registration closed for this address."
- [ ] Verify: `grep -nE '\$\{(n|s|p|c|log|a)\.[a-zA-Z_]+\}' js/*.js | grep -v escapeHtml` shows only numeric/ID-safe fields; `npm run check` passes.
- [ ] Commit `fix: escape user content in dashboards, fix session expiry, guard super-admin signup`.

### Task 2: Test harness that works every time

**Files:** Modify `package.json`; Create `scripts/check-sql.mjs`, `scripts/e2e.mjs`; Modify `scripts/e2e-test.mjs` → becomes the test body imported by `e2e.mjs`.

**Produces:** `npm run check` (unit + migrations), `npm run test:e2e` (self-starting server on a temp dir).

- [ ] `scripts/check-sql.mjs`: opens `new DatabaseSync(':memory:')` and `exec`s every `migrations/*.sql` in sorted order, failing with the file name on error.
- [ ] `scripts/e2e.mjs`: `mkdtemp` → `wrangler d1 migrations apply loomis_lms --local --persist-to <tmp>` → spawn `wrangler pages dev . --port 8799 --persist-to <tmp>` with `--binding SUPER_ADMIN_EMAIL=super@e2e.test` → wait for ready → run the tests → kill the server → `rm -rf <tmp>`. Exit code is the test result.
- [ ] `package.json` scripts: `"check:sql": "node scripts/check-sql.mjs"`, `"test": "for f in scripts/test-*.mjs; do node \"$f\" || exit 1; done"`, `"test:e2e": "node scripts/e2e.mjs"`.
- [ ] Run `npm run test:e2e` twice in a row; both pass.
- [ ] Commit `test: repeatable e2e on a temp database; check all migrations`.

### Task 3: Ledger migration

**Files:** Modify `migrations/0001_init.sql` (add `discount INTEGER NOT NULL DEFAULT 0` to `users`); Create `migrations/0014_ledger.sql`, `scripts/test-migration.mjs`.

`0014_ledger.sql`:
```sql
ALTER TABLE payments ADD COLUMN kind TEXT NOT NULL DEFAULT 'payment' CHECK (kind IN ('payment','discount','refund','correction'));
ALTER TABLE payments ADD COLUMN method TEXT DEFAULT '';
ALTER TABLE payments ADD COLUMN note TEXT DEFAULT '';
ALTER TABLE payments ADD COLUMN recorded_by TEXT DEFAULT '';
ALTER TABLE payments ADD COLUMN corrects_id TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN fees_charged INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notifications ADD COLUMN target_course_id TEXT DEFAULT '';
UPDATE users SET fees_charged = COALESCE(total_due,0) + COALESCE(total_paid,0) + COALESCE(discount,0) WHERE role = 'student';
INSERT INTO payments (id, user_id, amount, description, status, kind, note, recorded_by, date)
SELECT lower(hex(randomblob(16))), u.id,
       COALESCE(u.total_paid,0) + COALESCE(u.discount,0) - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.user_id = u.id),0),
       'Opening balance', 'Received', 'correction', 'Migrated from pre-ledger totals', 'system', CURRENT_TIMESTAMP
FROM users u
WHERE u.role = 'student'
  AND COALESCE(u.total_paid,0) + COALESCE(u.discount,0) - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.user_id = u.id),0) <> 0;
CREATE TABLE IF NOT EXISTS site_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_payments_user_kind ON payments(user_id, kind);
```
Tables already covered by migrations (rate_limits 0011, audit_logs 0009, other_services 0008, academic_calendar 0010, attendance_records 0013) are confirmed and only get `IF NOT EXISTS` guards where missing.

- [ ] **Failing test** `scripts/test-migration.mjs`: apply 0001–0013, insert legacy students: A (`total_due=3500,total_paid=3500,discount=0`, one payment row 3500), B (`total_due=2000,total_paid=4000,discount=1000`, no payment rows), C (`total_due=7000,total_paid=0`). Apply 0014. Assert `fees_charged − credited` equals the old `total_due` for A, B, C (3500, 2000, 7000); A has no correction row; B's correction = 5000.
- [ ] Run → fails (no 0014). Write 0014. Run → passes. `npm run check` passes.
- [ ] Commit `feat(db): append-only payment ledger with balance-preserving backfill`.

### Task 4: Backend split and route table

**Files:** Create `functions/_lib/http.js`, `auth.js`, `time.js`, `routes.js`, `students.js`, `money.js`, `attendance.js`, `comms.js`, `settings.js`, `admin.js`, `catalog.js`; Create `data/courses.json`; Rewrite `functions/api/[[path]].js`; Create `scripts/test-routes.mjs`; Update `scripts/test-super-admin.mjs` imports.

**Interfaces (produced):**
- `http.js`: `json(data, status=200, cookie=null)`, `error(msg, status)`, `httpError(msg, status)`, `readJson(req)`, `required(v,label)`, `oneOf(v, list, label)`, `intAmount(v,label)` (positive int or 400), `getCookie(req,name)`, `enforceSameOrigin(req, method)`, `clientIp(req)`.
- `auth.js`: `configure(env)`, `isSuperAdminEmail(email)`, `requireUser(ctx)`, `createPasswordHash`, `verifyPassword`, `assertRateLimit(env,key,limit)`, `sessionCookie`, `expiredSessionCookie`, `RATE_LIMITS`, handlers `signup, login, logout, me, forgotPassword, changePassword`.
- `time.js`: `centerToday(tz, now=new Date()) → 'YYYY-MM-DD'`, `centerWeekday(tz, now) → 'Sat'|'Sun'|…`, `daysAgo(dateStr, n) → 'YYYY-MM-DD'`.
- `catalog.js`: `COURSES` (from `data/courses.json`), `normalizeCourseIds(v) → string[]`, `totalCourseFee(ids) → number`.
- `routes.js`: `ROUTES: Array<[method, pattern, handler, roles]>`, `match(method, pathParts) → { handler, roles, params } | null`.
- `[[path]].js`: `onRequest(ctx)` (configure → same-origin → match → role gate → `handler(ctx, user, params, url)`), re-exports `isSuperAdminEmail`.

Role values: `'public'` (no session), `'any'` (any active user), `['admin','faculty',…]`, `'super'`.

- [ ] **Failing test** `scripts/test-routes.mjs`:
```js
import assert from 'node:assert/strict';
import { ROUTES, match } from '../functions/_lib/routes.js';
for (const [m, p, h, roles] of ROUTES) {
  assert.ok(typeof h === 'function', `${m} ${p} handler`);
  assert.ok(roles === 'public' || roles === 'any' || roles === 'super' || (Array.isArray(roles) && roles.length), `${m} ${p} roles`);
}
assert.deepEqual(match('POST', ['students', 'abc', 'ledger']).params, { id: 'abc' });
assert.equal(match('DELETE', ['students']), null);
assert.equal(match('GET', ['admin', 'users']).roles, 'super');
console.log('routes ok');
```
- [ ] Move handlers out of `[[path]].js` into modules, unchanged except: delete every `ensure*`/`ensureColumns` call; partial `updateStudent` (only keys present in body are written); `createStudent` duplicate email → 409; signup stores `courses` JSON and `fees_charged = totalCourseFee(ids)`; enum validation for status/role/attendance/installment fields.
- [ ] Login housekeeping: `DELETE FROM sessions WHERE expires_at < ?` and `DELETE FROM rate_limits WHERE reset_at < ?`.
- [ ] Pages routing check: `wrangler pages dev` → `curl /_lib/http.js` and `/functions/_lib/http.js` must not return source/handler output (`functions/` isn't a static path, and `_lib` has no `onRequest` exports). Record the result in the commit message.
- [ ] Run unit tests and the existing e2e → pass.
- [ ] Commit `refactor(api): split into modules behind a role-checked route table`.

### Task 5: Money module (ledger API)

**Files:** `functions/_lib/money.js`; Create `scripts/test-money.mjs`.

**Interfaces:**
- Pure: `ledgerCredit(rows) → number` where payment/discount/correction add `amount`, refund subtracts. `allocateInstallments(installments, credited, today) → installments with status 'paid'|'due'|'overdue'` (sorted by due date, greedy allocation, partially covered → 'due'/'overdue').
- SQL fragment `BALANCE_SQL`: subquery `(SELECT COALESCE(SUM(CASE kind WHEN 'refund' THEN -amount ELSE amount END),0) FROM payments WHERE user_id = users.id)` as `credited`.
- Routes: `GET students/:id/ledger` (admin, assigned faculty, self), `POST students/:id/ledger` (admin) body `{kind, amount, method, note, correctsId}`, `GET installments?userId=` (derived status), `POST installments` (admin; validates student; delete+insert in one `DB.batch`; ignores client ids), `GET money/summary?from&to` (admin: collected in range, outstanding total, overdue list).
- Serialized student gains `feesCharged, paid, discount, balance` (`paid` = payments − refunds; `discount` = discounts; `balance = feesCharged − credited`).

- [ ] **Failing test** `scripts/test-money.mjs`:
```js
import assert from 'node:assert/strict';
import { ledgerCredit, allocateInstallments } from '../functions/_lib/money.js';
assert.equal(ledgerCredit([{kind:'payment',amount:3000},{kind:'discount',amount:500},{kind:'refund',amount:1000},{kind:'correction',amount:-200}]), 2300);
const plan = [{id:'a',amount:3000,dueDate:'2026-09-01'},{id:'b',amount:3000,dueDate:'2026-10-01'},{id:'c',amount:1000,dueDate:'2026-11-01'}];
assert.deepEqual(allocateInstallments(plan, 3500, '2026-10-07').map(i => i.status), ['paid','overdue','due']);
assert.deepEqual(allocateInstallments(plan, 7000, '2026-10-07').map(i => i.status), ['paid','paid','paid']);
assert.deepEqual(allocateInstallments([], 0, '2026-10-07'), []);
console.log('money ok');
```
- [ ] Implement. Overpayment guard: payment/discount where `amount > balance` → 400 "Amount exceeds balance due (৳X)." Refund where `amount > paid` → 400. Correction: non-zero signed int, `note` required.
- [ ] Remove `totalPaid/discount/totalDue` writes from `updateStudent`; when `courses` change, set `fees_charged = totalCourseFee(newIds)`.
- [ ] Unit tests pass; commit `feat(money): ledger endpoints, derived installment status, money summary`.

### Task 6: Attendance in center time + alerts + today's classes

**Files:** `functions/_lib/time.js`, `functions/_lib/attendance.js`; Create `scripts/test-time.mjs`.

**Interfaces:** `GET attendance?date&courseId` (as now), `POST attendance` (date must equal `centerToday`), `GET attendance/alerts` (admin/faculty: students with ≥3 `absent` in the last 14 days, scoped to faculty), `GET attendance/today` (admin/faculty: groups of active students whose `class_days` include today's weekday, keyed `courseId|classTime`, with `marked` boolean).

- [ ] **Failing test** `scripts/test-time.mjs`:
```js
import assert from 'node:assert/strict';
import { centerToday, centerWeekday, daysAgo } from '../functions/_lib/time.js';
assert.equal(centerToday('Asia/Dhaka', new Date('2026-10-07T19:30:00Z')), '2026-10-08');
assert.equal(centerToday('Asia/Dhaka', new Date('2026-10-07T17:59:00Z')), '2026-10-07');
assert.equal(centerWeekday('Asia/Dhaka', new Date('2026-10-07T19:30:00Z')), 'Thu');
assert.equal(daysAgo('2026-10-08', 14), '2026-09-24');
console.log('time ok');
```
- [ ] `class_days` parsing: case-insensitive match of 3-letter weekday tokens in the free-text field (`'Sat, Mon, Wed'`, `'sat/mon/wed'`). Free text with no weekday tokens (e.g. `'3 days a week'`) ⇒ the student is not in any "today" class but still appears in the full roster.
- [ ] Tests pass; commit `feat(attendance): center timezone, today's classes, absence alerts`.

### Task 7: Onboarding + communication API

**Files:** `functions/_lib/students.js`, `functions/_lib/comms.js`.

**Interfaces:** `POST students/:id/approve` (admin) body `{courses, assignedFacultyId, classDays, classTime, installments?: {count, firstDue}}`: one batch that sets status active, courses and `fees_charged`, schedule, and an evenly split plan (remainder on the last installment). `POST notifications` accepts `targetType: 'course'` + `targetCourseId` (admin only); the student query adds `OR (target_type='course' AND instr(?, '"'||target_course_id||'"') > 0)`, bound to the student's `courses` JSON. Notification `imageUrl` must be `https:` or `data:image/` and ≤ 700 KB, else 400. Service `url` must be `https:` or start with `#`.

- [ ] E2E cases (added in Task 15) cover approve-with-plan and course audience.
- [ ] Commit `feat(api): one-step approval with plan; course-targeted notifications; URL validation`.

### Task 8: Frontend core

**Files:** Create `js/core/dom.js`, `js/core/api.js`, `js/core/catalog.js`, `js/core/format.js`, `js/core/ui.js`, `data/center.json`; Create `scripts/test-frontend-lint.mjs`, `scripts/test-format.mjs`.

**Interfaces:**
- `dom.js`: `h(tag, attrs?, ...children)` (attrs: `class`, `dataset` object, `on` rejected, `href`/`src` sanitized via `safeUrl`, boolean attrs, `style` rejected), `safeUrl(v, {media})`, `$(sel, root)`, `$$(sel, root)`, `delegate(root, handlers)` (click + submit on `[data-action]`; calls `handlers[name](el, event)`), `clear(el)`.
- `api.js`: `api(path, {method, body})` → JSON or throws `ApiError {message, status, field}`, `getMe()`, `logout()`.
- `catalog.js`: `loadCatalog() → Promise<COURSES>`, `courseName(id)`, `courseNames(ids)`, `courseOptions(selected[])` → `<option>` elements grouped by category.
- `format.js` (pure, no DOM): `money(n) → '৳7,000'`, `date(v) → '07 Oct 2026'`, `dateTime(v)`, `todayIn(tz)`, `CENTER_TZ`.
- `ui.js`: `toast(msg, type)`, `openDialog(id)`, `closeDialog(el)`, `formData(form) → object`, `showFieldError(form, ApiError)`, `confirmAction(msg) → Promise<boolean>` (uses a shared `<dialog>`), `printReceipt(receipt, center)`.

- [ ] **Failing tests:** `test-format.mjs` (`money(7000)==='৳7,000'`, `money(0)==='৳0'`, `date('2026-10-07')==='07 Oct 2026'`, `date('')==='—'`). `test-frontend-lint.mjs` scans `*.html` and `js/**/*.js` and fails on `/\son[a-z]+=/i` in HTML, `/\.innerHTML\s*=/` and `insertAdjacentHTML` in JS, and `style="` in HTML/JS.
- [ ] Implement core. Lint stays failing until Task 14 removes the legacy files, so the lint test skips files listed in a `LEGACY` array that Task 14 empties.
- [ ] Commit `feat(ui): core DOM, API, catalog and format modules`.

### Task 9: Stylesheet

**Files:** Create `styles/app.css` (tokens, reset, layout shell, components, responsive, print).

- [ ] Tokens: `--c-primary` (+ `-strong`, `-soft`), `--c-accent`, neutrals `--c-bg/-surface/-border/-text/-muted`, `--c-success/-warning/-danger`, spacing `--s-1..--s-8` (4px scale), `--r-sm/-md/-lg`, `--shadow-1/-2`, type `--fs-xs..--fs-2xl`. `[data-theme="indigo"|"coral"|"emerald"]` override primary tokens (student theme picker).
- [ ] Components: `.app` (sidebar + main grid ≥1024px; bottom-tab nav <1024px for faculty/student), `.card`, `.stack`, `.row`, `.grid-3`, `.btn` (`--primary/--ghost/--danger/--sm`), `.field`, `.badge--{success,warning,danger,muted}`, `.table` (stacked cards <640px via `data-label`), `dialog`, `.toast`, `.att-row` (P/A/L/E segmented buttons ≥44px tap targets), `.stat`, `.empty`, `.ledger`, `@media print` receipt.
- [ ] Commit `feat(ui): token-based stylesheet`.

### Task 10: Login page

**Files:** Rewrite `index.html`; Create `js/pages/login.js`; delete `js/auth.js` in Task 14.

- [ ] Tabs as buttons with `data-action="tab"`; forms are real `<form>` with `required`, `type=email`, `minlength=8`; signup course is a multi-select built from `courseOptions()`. Maintenance banner built with `h()`. Forgot password in a `<dialog>`.
- [ ] Commit `feat(ui): login and signup page on the new core`.

### Task 11: Admin shell, desk, students, profile, money

**Files:** Rewrite `admin-dashboard.html` (shell + `<dialog>`s only); Create `js/admin/main.js`, `desk.js`, `students.js`, `profile.js`, `money.js`.

- [ ] `main.js`: auth guard (admin/faculty), maintenance gate, role config, hash router `#desk`, `#students`, `#student/<id>`, `#money`, `#attendance`, `#comms`, `#settings`; nav for admin: Desk · Students · Money · Attendance · Communication · Settings; faculty: Today · Students · Messages · Settings.
- [ ] `desk.js`: search (name/ID/phone/email → `#student/<id>`), Pending card (→ Review dialog), Dues card (balance > 0 with an installment overdue or due within 7 days; "Pay" → Record payment dialog), Attendance today card (from `attendance/today`), Recent activity (last 10 audit logs).
- [ ] `students.js`: filterable table (course, status, search) + Add student dialog + Review dialog (shared form module `studentForm(student?)`).
- [ ] `profile.js`: header, balance, actions, tabs Overview/Ledger/Plan/Attendance; Edit, Reset password, Suspend/Reactivate.
- [ ] `money.js`: Record payment / Discount / Refund / Correction dialog with before→after preview; Print receipt; plan editor (rows of date + amount, "split N" helper); Money page: summary for a date range + outstanding list sorted by balance.
- [ ] Commit `feat(admin): desk, students, profile and ledger UI`.

### Task 12: Attendance UI

**Files:** Create `js/admin/attendance.js`.

- [ ] Today view: class cards from `attendance/today` + "All my students" fallback roster; alerts banner from `attendance/alerts`.
- [ ] Roster: default Present (or saved status), P/A/L/E buttons, optional note, "All present" action, sticky Save, unsaved-changes guard on navigation.
- [ ] Commit `feat(attendance): phone-first today view and roster`.

### Task 13: Communication + settings UI

**Files:** Create `js/admin/comms.js`, `js/admin/settings.js`.

- [ ] Compose dialog: audience select (role-dependent), course or student picker, title, body, optional image (file ≤ 700 KB → data URL, or https URL). Sent list with delete.
- [ ] Announcements CRUD (title, body, image, video, link, gradient preset select), Calendar CRUD, Services CRUD.
- [ ] Settings: change own password; admin: maintenance toggle, clear caches / force reload; super: users table (role select, reset password), audit log.
- [ ] Commit `feat(admin): communication and settings`.

### Task 14: Student app + legacy removal + CSP + caching

**Files:** Rewrite `student-dashboard.html`; Create `js/student/main.js`; Delete `js/app-data.js`, `js/api-client.js`, `js/auth.js`, `js/admin-dashboard.js`, `js/student-dashboard.js`, `styles/main.css`, `styles/auth.css`, `styles/dashboard.css`, `styles/admin.css`; Modify `_headers`, `sw.js`, `manifest.json`, `scripts/check-html.mjs`, `package.json` (`check:js` covers `js/**/*.js` and `functions/**/*.js`).

- [ ] Student hash routes: `#home` (next class, balance + next installment, attendance % this month, unread notices, announcements slideshow), `#course`, `#payments` (ledger + plan), `#notices`, `#attendance`, `#calendar`, `#services`, `#contact` (from `data/center.json`), `#account` (profile, password, theme).
- [ ] `_headers`: one CSP for all pages: `default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self'; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; upgrade-insecure-requests`. `/js/*`, `/styles/*`, `/data/*` → `Cache-Control: no-cache`.
- [ ] Announcement video embed: the API now only accepts youtube-nocookie / player.vimeo embed URLs (matches the CSP).
- [ ] `sw.js`: new asset list, network-first for everything static, cache version `loomis-lms-v100`.
- [ ] Empty the `LEGACY` array; `npm run check` passes (lint included).
- [ ] Commit `feat(student): new student app; remove legacy UI; strict CSP`.

### Task 15: E2E coverage + browser verification

**Files:** Modify `scripts/e2e-test.mjs`; Create `scripts/seed-demo.mjs`.

- [ ] New e2e cases: XSS name round-trips as a literal string; duplicate email via admin create → 409; ledger payment → balance; overpayment → 400; correction requires note; refund > paid → 400; faculty → other faculty's student ledger/attendance → 403; approve-with-plan creates N installments summing to the fee; course-targeted notification visible to an enrolled student and not to another; expired session (manually expired row) → 401; `attendance/today` returns a class for a student scheduled today.
- [ ] `scripts/seed-demo.mjs <baseUrl>`: creates a super admin, a faculty member, 8 students across 3 courses with schedules incl. today, payments, a discount, a plan with one overdue installment, attendance for today, 2 notifications, 1 announcement, calendar entries.
- [ ] Browser pass (Playwright) on seeded data at 1440×900 and 390×844: login → desk → profile → record payment → receipt; faculty today → roster save; student home/payments/notices. Check the console has no errors and no CSP violations; confirm the XSS-named student renders as text.
- [ ] Commit `test: e2e coverage for ledger, permissions, onboarding, XSS; demo seed`.

### Task 16: Screenshots + README

**Files:** Create `docs/screenshots/*.png`; Rewrite `README.md`; Update `SETUP-GUIDE.md` (migration + backup steps, `CENTER_TZ`, super-admin warning, `data/center.json`, `data/courses.json`).

- [ ] Screenshots: `desk.png`, `student-profile.png`, `record-payment.png`, `receipt.png` (1440), `faculty-attendance.png`, `student-home.png` (390, framed side by side in README).
- [ ] README sections: overview + screenshots, features by role, architecture diagram (request flow), repository layout, data model (tables + ledger rules + balance formula), API route/permission table (generated from `ROUTES` by `scripts/print-routes.mjs`), security model (sessions, PBKDF2, rate limits, same-origin, CSP, no-HTML rendering), configuration (`SUPER_ADMIN_EMAIL`, `CENTER_TZ`, json files), local dev, testing, deployment + migration/backup/rollback, limitations/roadmap.
- [ ] Commit `docs: technical README with screenshots`.

### Task 17: Whole-branch review

- [ ] Dispatch one fresh reviewer (most capable model) over `git diff main...HEAD` against spec + plan; fix confirmed findings; re-run `npm run check` and `npm run test:e2e`.
