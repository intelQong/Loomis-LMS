<p align="center">
  <img src="public/assets/logo.svg" alt="Loomis LMS" width="72">
</p>

<h1 align="center">Loomis LMS</h1>

<p align="center">
  <strong>A self-hosted learning management system for English language teaching and test-preparation centers, built with TypeScript, Cloudflare Pages, and D1.</strong>
</p>

<p align="center">
  <a href="https://github.com/intelQong/Loomis-LMS/actions/workflows/ci.yml"><img src="https://github.com/intelQong/Loomis-LMS/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/runtime-Cloudflare%20Pages%20%2B%20D1-F38020.svg" alt="Cloudflare Pages + D1">
  <img src="https://img.shields.io/badge/runtime%20deps-0-brightgreen.svg" alt="Zero runtime dependencies">
  <img src="https://img.shields.io/badge/license-GPLv3-blue.svg" alt="License: GPLv3">
</p>

<p align="center">
  <a href="#screenshots">Screenshots</a> •
  <a href="#functional-scope">Functional scope</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#data-model">Data model</a> •
  <a href="#http-api">HTTP API</a> •
  <a href="#security-controls">Security controls</a> •
  <a href="#local-development">Local development</a> •
  <a href="#deployment">Deployment</a> •
  <a href="#validation">Validation</a>
</p>

Loomis LMS manages enrollment, student records, course schedules, attendance, fee collection, and communications for English language teaching centers. It runs on Cloudflare Pages, Pages Functions, and D1. Browser and Node.js source files use TypeScript; the build compiles browser modules to JavaScript in `public/`. The project has no production npm dependencies.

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

## Functional scope

### Administration

- Search student records by name, ID, phone number, or email. Review pending registrations, overdue fees, upcoming installments, attendance status, and recent activity.
- Approve registrations, assign faculty, set course schedules, and create monthly installments in one server-side operation.
- Manage student profiles, payment plans, attendance history, messages, password resets, and account status.
- Record payments through cash, bKash, Nagad, bank transfer, or card. Review balance changes before submission and print receipts.
- Record discounts, refunds, and corrections. Review collection summaries and outstanding balances by date range and urgency.
- Send messages to all students, course cohorts, faculty assignments, or individual students. Manage announcements, calendar events, and service links.
- Configure maintenance mode, manage super-admin roles, and review the audit log.

### Faculty

- View classes scheduled for the current date in the configured center timezone.
- Record attendance for assigned students and review alerts for students with repeated absences.
- Access only assigned students' profiles, attendance, and communications.

### Students

- View the next scheduled class, current balance, upcoming installments, attendance, and notices.
- Access payment history, course details, calendar events, service links, and center contact information.
- Install the responsive student application as a Progressive Web App (PWA).

## Architecture

The application separates browser source, static assets, Pages Functions, and database schema. The build emits browser JavaScript to `public/`; Wrangler compiles TypeScript Pages Functions from `functions/`.

```mermaid
flowchart LR
  Browser["Browser"]
  Static["Cloudflare Pages<br/>public/"]
  Functions["Pages Functions<br/>functions/**/*.ts"]
  Database[("Cloudflare D1")]
  Source["TypeScript source<br/>src/"]
  Source -->|"npm run build"| Static
  Browser -->|"HTML, CSS, generated ES modules"| Static
  Browser -->|"/api/* JSON requests"| Functions
  Functions --> Database
```

- **Browser source:** `src/js/`, `src/data/`, and `src/sw.ts` compile to ES modules and data files under `public/`. The build removes stale generated browser assets before copying current output.
- **Pages Functions:** `functions/api/[[path]].ts` dispatches requests to handlers in `functions/_lib/`. The dispatcher matches routes and checks roles; handlers validate input and enforce record ownership.
- **Shared catalog:** `src/data/courses.ts` is imported by browser and server code to keep course fees and metadata consistent.
- **Database schema:** SQL files in `migrations/` define D1 schema changes. Request handlers do not create or alter tables.
- **DOM rendering:** `src/js/core/dom.ts` builds elements without HTML strings, filters URL attributes, and rejects `on*`, `style`, and `innerHTML` attributes. Delegated actions use `data-action`.
- **Center timezone:** Client and server derive attendance dates from `CENTER_TZ`, which defaults to `Asia/Dhaka`.

### Repository layout

| Path | Purpose |
|---|---|
| `public/` | Pages output: HTML, CSS, static assets, generated JavaScript, and web app metadata. |
| `src/js/` | TypeScript browser modules. |
| `src/data/` | Shared course catalog and center configuration. |
| `src/sw.ts` | TypeScript service-worker source, compiled to `public/sw.js`. |
| `functions/` | TypeScript Pages Functions and API handlers. |
| `migrations/` | Ordered SQL migrations applied to D1. |
| `scripts/` | TypeScript tests, E2E runner, seed utility, and maintenance commands. |
| `docs/` | Screenshots, setup documentation, specifications, and migration records. |

## Data model

| Table | Data and constraints |
|---|---|
| `users` | Student and staff accounts, roles, status, course assignments, faculty ownership, schedules, and `fees_charged`. |
| `sessions` | Opaque session identifiers linked to users, with one-day expiration. |
| `payments` | Append-only fee ledger. Rows record payment, discount, refund, or correction amounts and include actor, date, method, and correction references. |
| `installments` | Scheduled due dates and amounts. Paid, due, and overdue states are derived from ledger credits. |
| `attendance_records` | Attendance status keyed by student, date, and course. |
| `notifications` | Messages targeted to all users, a course, assigned students, or an individual. |
| `announcements`, `academic_calendar`, `other_services` | Student-facing announcements, events, and service links. |
| `audit_logs` | Actor and operation details for staff writes. |
| `rate_limits`, `site_settings` | Authentication throttling and maintenance-mode configuration. |

### Ledger invariants

The application computes balances from append-only ledger entries:

```
credited = Σ payment + Σ discount + Σ correction − Σ refund
balance  = users.fees_charged − credited
```
- `fees_charged` is set from the course catalog during creation or approval. It is recalculated only when a student's course list changes.
- Payments and discounts cannot exceed the current balance. Refunds cannot exceed the amount paid. Corrections require a reason and can be negative.
- Ledger entries are never updated or deleted. Corrections reference the affected entry through `corrects_id`; untargeted corrections adjust the fee.
- Installment status is derived by applying ledger credits in due-date order. Fully covered installments are paid; uncovered installments are due or overdue based on their due date.
- Migration `0014` converts legacy totals into ledger entries while preserving balances. `scripts/test-migration.ts` verifies the conversion.

## HTTP API

The API uses JSON requests and responses under `/api`. Errors use the shape
`{ "error": "message", "field"?: "inputName" }`. Status codes distinguish
validation, authentication, authorization, missing records, conflicts, and
rate limits. Routes are defined in [`functions/_lib/routes.ts`](functions/_lib/routes.ts) and printed by `npx tsx scripts/print-routes.ts`.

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

"Any signed-in user" routes still enforce row ownership. Students can access only their own ledger, plan, attendance, and messages. Faculty can access only assigned students.

## Security controls

| Layer | What it does |
|---|---|
| Password storage | PBKDF2-SHA-256 with 100,000 iterations and a per-user salt. Legacy SHA-256 hashes upgrade on the next successful login. |
| Session management | Random session IDs are stored in `HttpOnly; SameSite=Lax; Secure` cookies. Sessions expire after one day; password changes revoke other sessions. |
| Privileged account | `SUPER_ADMIN_EMAIL` controls automatic super-admin promotion. The application fails closed when it is unset and prevents signup with that address after an admin exists. |
| Authorization | The dispatcher enforces route roles. Handlers enforce row ownership for faculty and students. |
| Cross-site request forgery | State-changing requests must pass same-origin checks using `Sec-Fetch-Site` and `Origin`. |
| Rate limiting | Authentication and password-management operations are throttled by IP address and account. |
| Cross-site scripting | The UI builds elements through `h()`. Server validation restricts URLs, image data, video embeds, and gradients. Content Security Policy (CSP) blocks inline scripts and styles. |
| Information exposure | Pages deploys `public/` only. Unexpected errors return generic responses without SQL details. |
| Audit logging | Staff changes to students, payments, attendance, communications, and settings record the actor and operation. |

## Local development

Use Node.js 22.13 or newer. Local test scripts use the built-in `node:sqlite` module. A Cloudflare account is required to create remote resources or deploy.

```bash
git clone https://github.com/intelQong/Loomis-LMS.git
cd Loomis-LMS
npm ci

# Set the local super-admin email in .dev.vars.
printf 'SUPER_ADMIN_EMAIL=admin@example.test\n' > .dev.vars

npm run d1:migrate:local
npm run dev
```

`npm run dev` builds browser assets before starting Pages on `http://127.0.0.1:8788`. Sign up with the configured super-admin email to create the initial administrator.

To load sample data, set `SUPER_ADMIN_EMAIL=admin@example.test` in `.dev.vars` and run `npx tsx scripts/seed-demo.ts http://127.0.0.1:8788`. The seed script accepts local URLs only. Its sample accounts use the password `password123`.

### Configuration

| Setting | Configuration location | Description |
|---|---|---|
| `SUPER_ADMIN_EMAIL` | `.dev.vars`; Pages project variables | Email address eligible for super-admin promotion. |
| `CENTER_TZ` | `.dev.vars`; Pages project variables | IANA timezone used for attendance dates. Defaults to `Asia/Dhaka`. |
| `DB` | `wrangler.toml`; Pages D1 binding | D1 database binding for `loomis_lms`. |
| Course catalog | `src/data/courses.ts` | Course name, category, duration, fee, features, and default schedule. |
| Center profile | `src/data/center.ts` | Center contact details used by the application. |
| Theme tokens | `public/styles/app.css` | CSS custom properties for application colors. |

## Deployment

The repository includes GitHub Actions workflows for D1 provisioning and Pages deployment. Configure `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as repository secrets before running them.

1. Run the [Cloudflare D1 Setup workflow](.github/workflows/cloudflare-d1-setup.yml) with `create_database=true` once, then apply migrations.
2. Set the Pages D1 binding to `DB` and bind it to `loomis_lms`. Configure `SUPER_ADMIN_EMAIL` and, if needed, `CENTER_TZ` in the Pages project environment.
3. Run the [Deploy Cloudflare Pages workflow](.github/workflows/deploy-cloudflare-pages.yml), or push to `main` or `master` to trigger deployment.

The deployment workflow installs dependencies, builds browser assets, runs checks, and deploys `public/` to the `loomis-lms` Pages project.

For a local CLI deployment, create the database once, place its ID in `wrangler.toml`, apply migrations, then deploy:

```bash
npm run d1:create
npm run d1:migrate:remote
npm run deploy
```

`npm run deploy` builds browser assets before publishing. If you use Cloudflare Pages Git integration instead, configure the build command as `npm ci && npm run build` and the output directory as `public/`. Do not publish the repository root.

### Upgrading an existing installation

Back up the remote database before applying pending migrations. Migration `0014` converts legacy payment totals into ledger entries while preserving student balances.

```bash
npx wrangler d1 export loomis_lms --remote --output backup-$(date +%F).sql
npm run d1:migrate:remote
```

Deploy the updated application after the migration, then compare several student balances with the backup. To roll back, restore the export to a new database and update the Pages D1 binding.

## Validation

Run the build and checks before deploying. The build generates Cloudflare binding types, type-checks server and browser code, and compiles browser TypeScript into `public/`.

```bash
npm ci
npm run build
npm run check
npm run test:e2e
```

`npm run check` type-checks the server, checks generated JavaScript syntax and HTML, applies all migrations to an in-memory SQLite database, and runs the `scripts/test-*.ts` unit tests. The end-to-end runner starts Wrangler with an isolated local D1 database and exercises the application through its HTTP interface.

Unit tests invoke the API handlers against an in-memory SQLite stand-in for D1. Coverage includes authentication, session expiry, route permissions, ledger calculations, installment allocation, migrations, center-timezone dates, attendance authorization, onboarding, notifications, URL validation, display formatting, and frontend markup checks.

## Documentation

- [Cloudflare D1 Setup workflow](.github/workflows/cloudflare-d1-setup.yml): create the database, apply migrations, and optionally promote an administrator.
- [Cloudflare Pages deployment workflow](.github/workflows/deploy-cloudflare-pages.yml): build, validate, and deploy the application.
- [Security assessment](SECURITY-AUDIT.md): earlier review of application security controls.
- [Design specifications](docs/superpowers/specs): product and architecture decisions.

## License

Loomis LMS is licensed under the [GNU General Public License v3.0](LICENSE). You may use, modify, and distribute the software, including for commercial purposes, under the terms of that license.

---

<p align="center">
  Developed by <a href="https://www.acuqo.com/">Acuqo Technology</a> • Maintained by <a href="https://github.com/intelQong">intelQong</a><br>
  Built on <a href="https://pages.cloudflare.com/">Cloudflare Pages</a> & <a href="https://developers.cloudflare.com/d1/">D1</a><br>
  <sub>In daily production at AIMS English, Chattogram</sub>
</p>
