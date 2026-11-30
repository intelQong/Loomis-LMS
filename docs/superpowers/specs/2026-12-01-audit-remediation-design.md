# Project audit remediation design

## Context

The project audit found races in ledger validation and rate limiting, permissive calendar-date validation, unsafe deployment instructions in the setup guide, vulnerable development dependencies, best-effort audit logging, and shared E2E test state.

The application currently passes its build, unit checks, and 45 E2E checks. These fixes preserve existing API shapes and normal user flows while making database invariants reliable under concurrent requests.

## Goals

- Prevent concurrent ledger requests from exceeding payment, discount, or refund limits.
- Enforce authentication rate limits atomically.
- Reject impossible calendar dates at all API boundaries.
- Ensure successful business writes and their audit records commit or roll back together.
- Make every deployment guide build TypeScript and publish only `public/`.
- Resolve all actionable npm audit advisories without introducing production dependencies.
- Allow concurrent E2E runs without sharing ports or database files.
- Add regression tests for the corrected edge cases.

## Design

### Ledger integrity

Keep the current API and error response format. Move the payment, discount, and refund limit checks into the SQL statement that inserts each ledger entry. The statement will calculate the current credited balance or paid total from D1 at insert time and return the inserted ID only when the limit is satisfied. A failed conditional insert returns the existing validation error; corrections retain their current signed-amount behavior.

Re-read the ledger-derived balance after a successful insert so the response reflects committed data. Add a concurrent API test in which competing requests target the same available balance; only requests within the cap may succeed.

### Atomic authentication throttling

Replace the rate-limit read/check/write sequence with one SQLite upsert that resets expired windows or increments active windows and returns the resulting count. Reject requests when the returned count exceeds the configured maximum. This makes concurrent attempts consume the same counter rather than bypassing the threshold.

### Calendar-date validation

Retain the `YYYY-MM-DD` format check, parse the components as a UTC date, and require the parsed year, month, and day to equal the submitted components. Reject normalized dates such as February 31. Add coverage for invalid month lengths, leap years, and valid boundary dates.

### Transactional audit records

Replace the helper that catches audit-write failures with a prepared audit statement. Batch that statement with each related business mutation, including multi-statement changes such as approval, password resets, ledger operations, attendance batches, and installment-plan replacement. A failed batch must not report success or leave the business mutation committed without its audit record.

For password-reset requests that only create an audit event, execute the audit statement directly and surface failures through the existing API error handling.

### Deployment documentation

Update `SETUP-GUIDE.md` so dashboard, local, and Wrangler deployment instructions run `npm ci` and `npm run build`, and publish `public/`. Remove commands that publish the repository root or skip compilation. Keep the GitHub Actions workflow instructions aligned with current workflow names and configuration. Regenerate `SETUP-GUIDE.pdf` from the revised Markdown.

### Dependency advisories

Update affected development dependencies within declared compatibility ranges, reviewing each lockfile change and its audit result. Keep runtime dependencies at zero. Do not apply a broad major-version upgrade unless the advisory fix requires it.

### E2E isolation

Create a unique ignored D1 persistence directory for each E2E invocation and select a distinct available local port when `E2E_PORT` is not provided. Preserve the environment override for reproducible local runs. Ensure cleanup removes only the directory created by that invocation.

## Error handling and compatibility

- Existing endpoint paths and successful response shapes remain unchanged.
- Rejected dates and financial-limit violations continue to return HTTP 400 with a field-aware error where applicable.
- Rate-limit failures continue to return HTTP 429.
- Audit-write failures abort the associated D1 batch and use the existing generic server-error response.
- Local test resources remain under `.build/`; no production database or Pages deployment is part of this work.

## Validation

- Add unit coverage for impossible dates, atomic rate-limit increments, and transactional audit behavior.
- Add a concurrent ledger test for payment/refund caps.
- Run `npm run build`, `npm run check`, and `npm run test:e2e`, including overlapping E2E invocations.
- Run `npm audit` and `npm audit --omit=dev`; resolve all actionable advisories and confirm runtime dependencies remain empty.
- Verify setup-guide commands and PDF text describe the same `public/` deployment process.

## Non-goals

- Change product behavior, roles, API contracts, or ledger correction semantics.
- Deploy to Cloudflare or apply migrations to a remote D1 database.
- Add pagination or redesign dashboards.
- Add Acuqo Technology branding; that is a separate, already-approved change.
