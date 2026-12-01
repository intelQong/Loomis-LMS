# Audit Remediation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the audited financial, authentication, date-validation, audit-log, deployment-documentation, dependency, and E2E-isolation issues without changing existing API contracts.

**Architecture:** Keep existing handlers and response shapes, but enforce financial and rate-limit invariants in atomic SQLite statements and batch audit statements with business mutations. Strengthen shared date validation, isolate each E2E invocation, and align deployment guides and dependencies with the existing TypeScript build pipeline.

**Tech Stack:** TypeScript, Cloudflare Pages Functions, D1/SQLite, Node.js built-in test utilities, Wrangler, npm.

**Spec:** `docs/superpowers/specs/2026-12-01-audit-remediation-design.md`

## Global Constraints

- Existing endpoint paths and successful response shapes remain unchanged.
- Rejected dates and financial-limit violations continue to return HTTP 400 with a field-aware error where applicable.
- Rate-limit failures continue to return HTTP 429.
- Audit-write failures abort the associated D1 batch and use the existing generic server-error response.
- Local test resources remain under `.build/`; no production database or Pages deployment is part of this work.
- Runtime dependencies remain empty.
- E2E runs retain the `E2E_PORT` override and never remove another invocation's files.

---

### Task 1: Enforce Strict Dates and Atomic Rate Limits

**Files:**
- Modify: `functions/_lib/http.ts`
- Modify: `functions/_lib/auth.ts`
- Test: `scripts/test-record-guards.ts`
- Test: `scripts/test-time.ts`

**Interfaces:**
- `isIsoDate(value: unknown): value is string` accepts only real Gregorian calendar dates formatted `YYYY-MM-DD`.
- `assertRateLimit(env: AppEnv, key: string, limit: RateLimit): Promise<void>` increments or resets a counter in one SQLite upsert and throws HTTP 429 when the returned count is invalid or greater than `limit.max`.

- [x] **Step 1: Add date assertions** for impossible month/day values, leap-year validity, and valid year/month boundaries in the existing date test.
- [x] **Step 2: Run `npm test`** and confirm the impossible-date assertions fail against `Date.parse` normalization.
- [x] **Step 3: Replace permissive date parsing** with UTC component round-trip validation; retain the exact-format regular expression.
- [x] **Step 4: Add rate-limit assertions** for one atomic upsert, first attempt count, active-window increments, expired-window reset, and over-limit rejection using the D1 test database.
- [x] **Step 5: Run `npm test`** and confirm date and rate-limit tests pass, including malformed persisted-counter handling.

### Task 2: Make Ledger Caps Concurrency-Safe

**Files:**
- Modify: `functions/_lib/money.ts`
- Test: `scripts/test-money.ts`

**Interfaces:**
- `addLedgerEntry(...)` keeps the current JSON response and field-specific validation errors.
- The insert statement conditionally inserts payments/discounts only when the current ledger-derived balance covers the amount, and refunds only when the current corrected paid total covers the amount.

- [x] **Step 1: Add API regression assertions** that concurrently submit payments exceeding the same balance and refunds exceeding the same paid total; assert only requests within each cap return 201.
- [x] **Step 2: Run `npm test`** and confirm the concurrent cap assertions expose the check-then-insert race.
- [x] **Step 3: Move cap predicates into the ledger `INSERT ... SELECT`** using the same correction-aware paid and credited formulas as `functions/_lib/users.ts`; distinguish a rejected conditional insert from database errors.
- [x] **Step 4: Batch the ledger insert with its audit statement** and read the derived balance after commit for the response.
- [x] **Step 5: Run `npm test`** and confirm ordinary corrections, refunds, discounts, balances, and concurrent caps all pass.

### Task 3: Commit Audit Records With Business Changes

**Files:**
- Modify: `functions/_lib/http.ts`
- Modify: `functions/_lib/auth.ts`
- Modify: `functions/_lib/admin.ts`
- Modify: `functions/_lib/attendance.ts`
- Modify: `functions/_lib/comms.ts`
- Modify: `functions/_lib/money.ts`
- Modify: `functions/_lib/settings.ts`
- Modify: `functions/_lib/students.ts`
- Test: `scripts/test-record-guards.ts`

**Interfaces:**
- Add `auditStatement(env, actor, action, details, targetId?): D1PreparedStatement`, returning the audit insert without executing it or swallowing failures.
- Mutating operations append that statement to their D1 batch; password-reset requests with no business mutation execute the audit statement directly.

- [x] **Step 1: Add a regression test** that forces an audit insert to fail and asserts the associated business change is rolled back and the API returns the existing generic server error.
- [x] **Step 2: Run `npm test`** and confirm the test shows a successful business write despite a failed audit write.
- [x] **Step 3: Replace `logAction`** with the prepared-statement helper and batch it with every existing audited mutation: student create/update/approval/reset, admin updates, password change, ledger/plan changes, attendance, maintenance, notifications, announcements, services, and calendar entries.
- [x] **Step 4: Run `npm test`** and verify audit failure rollback, audit success records, and the unaffected no-audit endpoint behavior.

### Task 4: Isolate Concurrent E2E Invocations

**Files:**
- Modify: `scripts/e2e.ts`
- Test: `scripts/e2e.ts` using overlapping `npm run test:e2e` invocations

**Interfaces:**
- Preserve `E2E_PORT` as an explicit override; when unset, reserve an available local port for the invocation.
- Each run creates and removes only its own unique persistence directory beneath `.build/`.

- [x] **Step 1: Replace the fixed `.build/e2e` directory** with a per-run unique directory and add ephemeral-port selection using `node:net`.
- [x] **Step 2: Ensure every setup, spawn, error, and shutdown path removes only that invocation's directory** and propagates child-process errors.
- [x] **Step 3: Run one `npm run test:e2e`** to verify startup, API readiness, and cleanup.
- [x] **Step 4: Run two `npm run test:e2e` processes concurrently** and confirm both complete without port or D1 collisions.

### Task 5: Correct Deployment Guidance and Resolve Advisories

**Files:**
- Modify: `SETUP-GUIDE.md`
- Regenerate: `SETUP-GUIDE.pdf`
- Regenerate: `worker-configuration.d.ts` with the updated Wrangler lockfile
- Modify: `package.json` and `package-lock.json` only if an advisory fix requires dependency changes
- Verify: `README.md`, `src/js/core/shell.ts`, `public/index.html`, `public/styles/app.css`

- [x] **Step 1: Update deployment instructions** so dashboard and Wrangler paths run `npm ci` and `npm run build`, publish only `public/`, and use the existing GitHub workflow names.
- [x] **Step 2: Regenerate `SETUP-GUIDE.pdf`** from the revised Markdown and extract its text to confirm the same `public/` instructions are present.
- [x] **Step 3: Run `npm audit` and `npm audit --omit=dev`**; update only affected development dependencies within compatible ranges, keeping runtime dependencies empty.
- [x] **Step 4: Run `npm run build`, `npm run check`, and `npm run test:e2e`**; confirm the Acuqo branding remains visible and the PDF/Markdown deployment instructions agree.

## Self-Review

- **Spec coverage:** Tasks 1–5 cover atomic rate limits, strict dates, concurrency-safe ledger limits, transactional audit writes, deployment guide/PDF corrections, dependency advisories, concurrent E2E isolation, and regression validation.
- **Placeholders:** No unresolved implementation placeholders are included; concrete files, interfaces, commands, and expected behaviors are named.
- **Interface consistency:** `auditStatement` is consumed by every transactional caller; the rate-limit and date-validator signatures remain stable; ledger response types remain unchanged.

## Deferred Findings

- `isIsoDate` currently accepts `0000-01-01`; the Task 1 reviewer classified this as a minor Gregorian-calendar edge case. It is logged, not fixed in this remediation.
- An uncatchable SIGKILL can leave a stale E2E port-lock file; the Task 4 reviewer classified this as low priority. Graceful SIGINT/SIGTERM cleanup is implemented; SIGKILL recovery is logged, not fixed.
- The broader audit umbrella also mentions CacheStorage handling and scalability concerns. Those were not described in the approved design and remain outside this plan's verified scope.
