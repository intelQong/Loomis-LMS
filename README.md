<p align="center">
  <img src="public/assets/logo.svg" alt="Loomis LMS" width="72">
</p>

<h1 align="center">Loomis LMS</h1>

<p align="center">
  <strong>A self-hosted learning management system for English language teaching centers —<br>fees, attendance, onboarding and notices, on Cloudflare Pages + D1 with zero runtime dependencies.</strong>
</p>

<p align="center">
  <a href="https://github.com/intelQong/Loomis-LMS/actions/workflows/ci.yml"><img src="https://github.com/intelQong/Loomis-LMS/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/runtime-Cloudflare%20Pages%20%2B%20D1-F38020.svg" alt="Cloudflare Pages + D1">
  <img src="https://img.shields.io/badge/runtime%20deps-0-brightgreen.svg" alt="Zero runtime dependencies">
  <img src="https://img.shields.io/badge/license-GPLv3-blue.svg" alt="License: GPLv3">
</p>

<p align="center">
  <a href="#screenshots">Screenshots</a> •
  <a href="#what-it-does">Features</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#data-model">Data model</a> •
  <a href="#api">API</a> •
  <a href="#security-model">Security</a> •
  <a href="#getting-started">Getting started</a> •
  <a href="#deployment">Deployment</a> •
  <a href="#testing">Testing</a>
</p>

---

Loomis LMS runs the daily operations of an ELT / test-prep center (IELTS, PTE, spoken and business English): the front desk takes payments and approves signups, teachers mark attendance from their phones, and students see their schedule, balance and notices. It ships with an 11-course ELT catalog and is built around one rule: **the money is always right** — every taka is an append-only ledger entry with an author and a timestamp.

## Screenshots

| Front desk (admin) | Record a payment |
|---|---|
| ![Front desk](docs/screenshots/desk.png) | ![Record payment dialog](docs/screenshots/record-payment.png) |

| Students | Sign in |
|---|---|
| ![Student list](docs/screenshots/students.png) | ![Sign in](docs/screenshots/login.png) |

| Faculty: today (phone) | Faculty: marking attendance | Student: home |
|---|---|---|
| <img src="docs/screenshots/faculty-today.png" width="250" alt="Faculty today view"> | <img src="docs/screenshots/faculty-roster.png" width="250" alt="Attendance roster"> | <img src="docs/screenshots/student-home.png" width="250" alt="Student home"> |

## What it does

### Front desk (admin, desktop)
- **Desk** — one search box for any student (name, ID, phone, email), plus today's to-dos: signups waiting for approval, fees overdue or due within 7 days, which of today's classes are marked, and a recent-activity feed.
- **One-step onboarding** — *Review* a signup to confirm courses, assign a teacher, set class days/time (pre-filled from the course) and split the fee into monthly installments, in a single atomic request.
- **Student profile** — everything on one page: balance, ledger with running balance and who recorded each entry, payment plan with derived status, attendance history, edit / message / reset password / suspend.
- **Money** — record payments (cash, bKash, Nagad, bank, card) with a *before → after* balance preview and a **printable receipt**; discounts, refunds and corrections; collections for any date range; outstanding balances sorted by urgency.
- **Communication** — messages to all students, everyone in a course, one teacher's students or one student (optional image); announcement banners with YouTube/Vimeo video; academic calendar; service links.
- **Settings** — maintenance mode (students see a notice, staff keep working); super-admin role management and a full audit log.

### Teachers (faculty, phone-first)
- **Today** — the classes meeting today (from students' schedules, in the center's timezone); tap a class, everyone starts *present*, tap who is absent/late, save. About ten seconds per class.
- Absence alerts for students missing 3+ classes in two weeks.
- Their own students only: profiles, attendance, messages.

### Students (phone-first)
- Home: next class, balance and next installment, attendance this month, new notices, announcement slideshow.
- Payment history and plan, notices, attendance, course details, calendar, services, contact card, four colour themes, installable as a PWA.

## Architecture

```
Browser (static ES modules compiled from TypeScript) Cloudflare Pages Function         D1 (SQLite)
┌────────────────────────────────────┐   fetch   ┌──────────────────────────────┐    ┌──────────────┐
│ public/index.html  → js/pages/login │ ───────▶ │ functions/api/[[path]].ts     │ ─▶ │ users        │
│ admin-dashboard    → js/admin/*     │  /api/*   │   same-origin check           │    │ sessions     │
│ student-dashboard  → js/student/*   │ ◀─────── │   match route (routes.ts)     │    │ payments ◀── ledger
│ js/core: dom · api · ui · shell     │   JSON    │   enforce role, then handler  │    │ installments │
│ src/data/courses.ts (shared source) │           │ functions/_lib/* modules      │    │ attendance…  │
└────────────────────────────────────┘           └──────────────────────────────┘    └──────────────┘
```

- **Only `public/` is served.** Function source, migrations, scripts and local secrets (`.dev.vars`) are never published.
- **Routing and permissions live in one table** — [`functions/_lib/routes.ts`](functions/_lib/routes.ts). Each entry is `[method, pattern, handler, roles]`; the dispatcher rejects the request before the handler runs if the caller's role isn't listed. Handlers additionally enforce row ownership (a teacher can only touch their own students; a student only themselves). A unit test fails if any route lacks a role declaration.
- **Schema is owned by migrations.** No table is created or altered at request time.
- **One course catalog** — [`src/data/courses.ts`](src/data/courses.ts) is imported by both the browser and the API, so fees can't disagree.
- **No HTML strings in the UI.** Every element is built with `h()` ([`src/js/core/dom.ts`](src/js/core/dom.ts), compiled to `public/js/core/dom.js`), which inserts text as text nodes, filters URL attributes, and refuses `on*`/`style`/`innerHTML`. Clicks route through `data-action` delegation. A lint test fails the build on `innerHTML`, inline handlers, inline styles or inline scripts anywhere under `public/`.
- **Center time.** "Today" is computed in `CENTER_TZ` (default `Asia/Dhaka`) on both client and server, so attendance marked after midnight local time lands on the right date.

### Repository layout

```
public/                      ← the only thing deployed; browser JavaScript is generated from src/
  index.html                 sign in / sign up
  admin-dashboard.html       staff app shell (admins + faculty)
  student-dashboard.html     student app shell
  js/core/                   dom, api, ui, format, catalog, shell, pwa
  js/admin/                  desk, students, profile, money, attendance, comms, settings, state, main
  js/student/main.js         student app
  js/pages/login.js
  data/courses.js            course catalog (fees live here)
  data/center.js             center name, address, phone, WhatsApp (contact page + receipts)
  styles/app.css             one token-based stylesheet
  _headers  _redirects  sw.js  manifest.json
functions/
  api/[[path]].ts            dispatcher
  _lib/                      routes, http, auth, users, students, money, attendance, comms, settings, admin, catalog, time
src/
  data/                      shared course catalog and center details
  js/                        browser app and service worker source
migrations/                  0001 … 0014 (D1, applied in order)
scripts/                     tests, e2e runner, demo seed, route printer
docs/                        screenshots, design spec and implementation plan
```

## Data model

| Table | Purpose |
|---|---|
| `users` | Students and staff. `role` ∈ student / faculty / admin, `status` ∈ pending / active / suspended, `courses` (JSON array), `assigned_faculty_id`, schedule (`class_days`, `class_time`), `fees_charged`. |
| `sessions` | Opaque session IDs → user, 1-day expiry (HTTP-only cookie). |
| `payments` | **The fee ledger.** `kind` ∈ payment / discount / refund / correction, `amount`, `method`, `note`, `recorded_by`, `corrects_id`, `date`. Rows are never updated or deleted. |
| `installments` | The payment plan (due date + amount). Paid / due / overdue is derived, not stored. |
| `attendance_records` | One row per student × date × course, upserted. |
| `notifications` | Messages; `target_type` ∈ all / course / assigned / individual. |
| `announcements`, `academic_calendar`, `other_services` | Banners, calendar, student links. |
| `audit_logs` | Who did what, when (every write by staff). |
| `rate_limits`, `site_settings` | Login/signup throttling; maintenance flag. |

### Ledger rules
```
credited = Σ payment + Σ discount + Σ correction − Σ refund
balance  = users.fees_charged − credited
```
- `fees_charged` is set from the catalog when a student is created or approved, and recalculated only when their course list changes.
- Payments and discounts can't exceed the balance; refunds can't exceed what was paid; a correction needs a reason and may be negative (adds back to the balance). Mistakes are fixed by adding a correction, so history is never rewritten.
- A correction made from a ledger row ("Correct…") points at that row (`corrects_id`) and adjusts what it corrects: a corrected payment or refund changes *paid* and *collected*, a corrected discount changes *discount*. A correction with no target is a fee adjustment.
- Installment plans cover the whole course fee. Credited money is applied to installments in due-date order; fully covered ⇒ *paid*, otherwise *overdue* if past due, else *due*.
- Migration `0014` turned the old totals into ledger rows of the matching kind — the legacy discount as a `discount` row, paid amounts missing from `payments` as a `payment` (or `refund` if the total had been lowered) — so every balance, paid and discount figure was identical before and after (covered by `scripts/test-migration.ts`).

## API

All endpoints are JSON under `/api`. Errors are `{ "error": "message", "field"?: "inputName" }` with a meaningful status (400 validation, 401 not signed in, 403 not allowed, 404, 409 conflict, 429 rate limited). This table is generated from [`routes.ts`](functions/_lib/routes.ts) by `npx tsx scripts/print-routes.ts`.

| Method | Path | Who may call it |
|---|---|---|
| `POST` | `/api/auth/signup` | Anyone |
| `POST` | `/api/auth/login` | Anyone |
| `POST` | `/api/auth/logout` | Anyone |
| `POST` | `/api/auth/forgot-password` | Anyone |
| `GET` | `/api/auth/me` | Any signed-in user |
| `POST` | `/api/auth/change-password` | Any signed-in user |
| `GET` | `/api/settings/maintenance` | Anyone |
| `PUT` | `/api/settings/maintenance` | Admin |
| `GET` | `/api/students` | Admin, Faculty |
| `POST` | `/api/students` | Admin, Faculty |
| `GET` | `/api/students/:id` | Admin, Faculty |
| `PATCH` | `/api/students/:id` | Admin, Faculty |
| `POST` | `/api/students/:id/approve` | Admin |
| `POST` | `/api/students/:id/reset-password` | Admin |
| `GET` | `/api/students/:id/ledger` | Any signed-in user |
| `POST` | `/api/students/:id/ledger` | Admin |
| `GET` | `/api/money/summary` | Admin |
| `GET` | `/api/installments` | Any signed-in user |
| `POST` | `/api/installments` | Admin |
| `GET` | `/api/attendance` | Any signed-in user |
| `POST` | `/api/attendance` | Admin, Faculty |
| `GET` | `/api/attendance/today` | Admin, Faculty |
| `GET` | `/api/attendance/alerts` | Admin, Faculty |
| `GET` | `/api/students/:id/attendance` | Admin, Faculty |
| `GET` | `/api/notifications` | Any signed-in user |
| `POST` | `/api/notifications` | Admin, Faculty |
| `DELETE` | `/api/notifications/:id` | Admin, Faculty |
| `GET` | `/api/announcements` | Any signed-in user |
| `POST` | `/api/announcements` | Admin |
| `PATCH` | `/api/announcements/:id` | Admin |
| `DELETE` | `/api/announcements/:id` | Admin |
| `GET` | `/api/services` | Any signed-in user |
| `POST` | `/api/services` | Admin |
| `DELETE` | `/api/services/:id` | Admin |
| `GET` | `/api/calendar` | Any signed-in user |
| `POST` | `/api/calendar` | Admin |
| `DELETE` | `/api/calendar/:id` | Admin |
| `GET` | `/api/staff` | Admin |
| `GET` | `/api/admin/logs` | Admin |
| `GET` | `/api/admin/users` | Super admin |
| `PATCH` | `/api/admin/users/:id` | Super admin |

"Any signed-in user" routes still scope rows: students only ever see their own ledger, plan, attendance and messages; faculty only their assigned students.

## Security model

| Layer | What it does |
|---|---|
| Passwords | PBKDF2-SHA-256, 100,000 iterations, per-user salt, constant-time compare; legacy SHA-256 hashes upgraded on next login. |
| Sessions | Random session IDs (122 bits from `crypto.randomUUID`) in an `HttpOnly; SameSite=Lax; Secure` cookie, 1-day expiry checked against the current time; password changes sign out other sessions. |
| Super admin | `SUPER_ADMIN_EMAIL` is auto-promoted on login and fails closed when unset. Signing up with that address is refused once any admin exists. **Register it right after your first deploy.** |
| Authorization | Role gate in the dispatcher + row ownership checks in handlers. |
| CSRF | State-changing requests must be same-origin (`Sec-Fetch-Site` / `Origin`). |
| Rate limits | Login, signup, forgot-password, password changes and admin resets are throttled per IP (and account). |
| XSS | No HTML strings in the UI (`h()` + lint test); server validates URLs (https or `data:image` only, YouTube/Vimeo embeds only, preset gradients only); CSP `script-src 'self'`, no inline scripts or styles, frames limited to YouTube (privacy mode) and Vimeo. |
| Exposure | Only `public/` is deployed; unexpected errors return a generic message (no SQL text). |
| Audit | Staff changes to students, money, attendance, messages and settings are logged with the actor and a readable description. |

## Getting started

Requires Node 22.13+ and a Cloudflare account (free plan is fine). The local checks use Node's `node:sqlite` module.

```bash
git clone https://github.com/intelQong/Loomis-LMS.git
cd Loomis-LMS
npm install

# local secrets: the super admin address
echo "SUPER_ADMIN_EMAIL=you@example.com" > .dev.vars

npm run d1:migrate:local      # create the local database
npm run dev                   # builds browser assets, then serves at http://127.0.0.1:8788
```

Sign up with your `SUPER_ADMIN_EMAIL` and sign in — you are promoted to admin automatically. To explore with realistic data instead, start the server with `SUPER_ADMIN_EMAIL=boss@loomis.test` and run `npx tsx scripts/seed-demo.ts http://127.0.0.1:8788` (8 students, 2 teachers, payments, a plan with an overdue installment, attendance, messages; password `password123`). The seed script refuses non-local URLs.

### Configuration

| Setting | Where | Notes |
|---|---|---|
| `SUPER_ADMIN_EMAIL` | `.dev.vars` locally; Pages → Settings → Variables in production | Required for any admin to exist. |
| `CENTER_TZ` | same | IANA timezone for "today" (default `Asia/Dhaka`). |
| `DB` binding | `wrangler.toml` / Pages → Settings → Functions → D1 bindings | D1 database `loomis_lms`. |
| Courses & fees | `public/data/courses.js` | Name, category, duration, fee, features, default schedule. |
| Center details | `public/data/center.js` | Shown on the contact page, maintenance page and receipts. |
| Brand colours | `:root` tokens in `public/styles/app.css` | `--c-primary` and friends. |

## Deployment

**GitHub Actions (no local machine needed)** — add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as repository secrets, run *Cloudflare D1 Setup* (create database, then apply migrations), then *Deploy Cloudflare Pages*. Full walkthrough: [SETUP-GUIDE.md](SETUP-GUIDE.md).

**CLI**
```bash
npm run d1:create             # once; put the printed database_id in wrangler.toml
npm run d1:migrate:remote
npm run deploy                # builds browser assets, then deploys public/
```

> **If you connected the repo through the Cloudflare dashboard (Git integration), set the build command to `npm ci && npm run build` and the build output directory to `public`.** The build compiles browser TypeScript into JavaScript before Pages publishes the output; do not deploy the repository root, which can publish source files.

### Upgrading an existing installation
1. Back up: `npx wrangler d1 export loomis_lms --remote --output backup-$(date +%F).sql`
2. Apply migrations: `npm run d1:migrate:remote` (0014 converts payments to the ledger; balances are preserved).
3. Deploy, and set the build output directory to `public` if you use the dashboard integration.
4. Spot-check a few students' balances against the backup. To roll back, restore the export into a fresh database.

## Testing

```bash
npm run build       # compile TypeScript browser source before checks and E2E
npm run check       # type-checks, applies every migration to an empty DB, checks HTML, and runs all scripts/test-*.ts
npm run test:e2e    # starts wrangler with an isolated .build/e2e database and runs the end-to-end suite
```

Unit tests drive the real API handlers against an in-memory SQLite stand-in for D1 (`scripts/lib/d1.ts`), so they run in about a second: auth and session expiry, the route/permission table, ledger arithmetic and API rules, installment allocation, the balance-preserving migration, center-timezone dates, attendance scoping and alerts, onboarding and course messages, server-side URL validation, display formatting, and the no-HTML-strings lint. The e2e suite runs the same flows against real wrangler + D1.

## Documentation

- [SETUP-GUIDE.md](SETUP-GUIDE.md) — step-by-step Cloudflare setup (also as [PDF](SETUP-GUIDE.pdf)).
- [SECURITY-AUDIT.md](SECURITY-AUDIT.md) — earlier security assessment.
- [docs/superpowers/specs](docs/superpowers/specs) — design spec for the center-operations redesign.

## License

[GNU General Public License v3.0](LICENSE). You may run, modify and distribute it, including commercially, as long as derivative works stay open source under the GPLv3.

---

<p align="center">
  Maintained by <a href="https://github.com/intelQong">intelQong</a> • Built on <a href="https://pages.cloudflare.com/">Cloudflare Pages</a> & <a href="https://developers.cloudflare.com/d1/">D1</a><br>
  <sub>In daily production at AIMS English, Chattogram</sub>
</p>
