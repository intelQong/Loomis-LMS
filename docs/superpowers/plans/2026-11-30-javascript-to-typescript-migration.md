# JavaScript-to-TypeScript Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrate Loomis LMS application code and project scripts from JavaScript to strict TypeScript without changing user-visible behavior, API contracts, or database data.

**Architecture:** Keep Cloudflare Pages Functions as TypeScript under `functions/`, where Wrangler can process them, and move browser code plus shared data into a TypeScript source tree under `src/`. Compile browser modules to the existing `public/` deployment directory so the app remains native ES modules with no runtime dependencies. Type-check and run Node-side scripts/tests with development-only TypeScript tooling.

**Tech Stack:** TypeScript, `tsx`, Cloudflare Pages Functions, Wrangler, Node.js 20+, D1/SQLite, existing `node:assert` tests.

**Spec:** This plan is the migration proposal; there is no separate migration spec. It is based on the current architecture and constraints documented in `README.md`.

## Global Constraints

- Keep Cloudflare Pages + D1 and the existing API, authentication, permission, ledger, and migration behavior unchanged.
- Keep runtime dependencies at zero; TypeScript, its type packages, and `tsx` are development dependencies only.
- Only generated/static content in `public/` is deployed; never publish TypeScript source, scripts, migrations, or secrets.
- Use strict TypeScript checking; do not treat compile-time types as runtime validation for HTTP, database, or browser data.
- Generate Cloudflare binding types from the Wrangler configuration with `wrangler types`; do not hand-write an `Env` interface.
- Preserve native browser ES modules, current page URLs, service-worker behavior, and the existing `npm run check`/E2E guarantees.

---

## Current State and Scope

- The working tree was clean when this plan was prepared.
- `npm run check` currently passes: SQL migrations, HTML validation, and all 10 unit/integration test scripts pass.
- The project has about 3,500 lines of application JavaScript (browser modules, Pages Functions, shared data, service worker) and about 965 lines of Node scripts/tests.
- Browser code is currently served directly from `public/` with no build step. Pages Functions are in `functions/`; shared course data is imported by both browser and server code.
- CI runs `npm run check`. The deployment workflow currently deploys `public/` directly and does not install dependencies or build assets.

## Benefits and Trade-offs

**Expected benefits**

- Catch mismatched API response shapes, invalid role/status values, and many null/undefined mistakes during CI rather than at runtime.
- Make shared user, course, ledger, attendance, and API types visible to both client and server code; improve safe refactors and editor completion.
- Make Cloudflare bindings and request/response boundaries more explicit, reducing accidental assumptions in security-sensitive code.
- Improve maintainability as features and contributors grow; runtime performance is unchanged after compilation.

**Costs and risks**

- The initial conversion and type cleanup take meaningful engineering time; TypeScript cannot automatically make unvalidated external input safe.
- Browser TypeScript requires a build step. Local development, CI, Cloudflare Git integration, and deploy scripts must all build before serving/deploying.
- TypeScript and type packages add development dependencies and a compile-time toolchain, though no production runtime dependency is needed.
- Strict types may expose existing loose data shapes and require explicit narrowing. Overusing assertions to quiet errors would erase much of the safety benefit.
- Build output and service-worker caching need careful verification; stale or missing generated JavaScript could break production despite successful type-checking.
- Cloudflare Pages Functions, D1 types, and the shared client/server catalog need to type-check and run under both Wrangler and the existing Node test harness.

**Estimate (one experienced engineer, full-time)**

| Work | Estimate |
|---|---:|
| Tooling/build proof, project types, and shared contracts | 1–2 days |
| Pages Functions and shared server logic | 2–3 days |
| Browser modules and service worker | 2–3 days |
| Tests and Node scripts | 1–2 days |
| CI/deploy/docs integration and regression verification | 1–2 days |
| **Total, including integration buffer** | **7–12 working days** |

At part-time availability, plan for roughly 2–3 calendar weeks. If scripts/tests remain `.mjs` initially, the application migration is approximately 5–8 working days; migrating those later is optional and does not reduce application type safety. The largest estimate uncertainty is how much type narrowing is needed around legacy API/database data.

## Source and Output Map

| Current source | Planned TypeScript source | Generated/deployed output |
|---|---|---|
| `public/js/core/`, `public/js/admin/`, `public/js/student/`, `public/js/pages/` | `src/js/core/`, `src/js/admin/`, `src/js/student/`, `src/js/pages/` | Corresponding `.js` modules under `public/js/` |
| `public/data/courses.js`, `public/data/center.js` | `src/data/courses.ts`, `src/data/center.ts` | Corresponding `.js` files under `public/data/` |
| `public/sw.js` | `src/sw.ts` | `public/sw.js` |
| `functions/api/[[path]].js`, `functions/_lib/*.js` | Same paths with `.ts` extensions | Wrangler-compiled Pages Function |
| `scripts/*.mjs`, `scripts/lib/*.mjs` | Same paths with `.ts` extensions | Executed by `tsx` in development/CI only |
| `public/*.html`, `public/styles/`, `public/assets/`, `public/_headers`, `public/_redirects`, `public/manifest.json` | Unchanged | Existing static files in `public/` |

Generated browser `.js` files must not be committed. Keep HTML module URLs and relative emitted `.js` import specifiers stable so browser loading does not depend on TypeScript support.

## Implementation Tasks

### Task 1: Establish TypeScript tooling and prove the build/deploy shape

**Files:**
- Create: `tsconfig.json`
- Create: `tsconfig.browser.json`
- Create: `scripts/build.mjs`
- Generate: `worker-configuration.d.ts` with Wrangler
- Modify: `package.json`
- Modify: `.gitignore`
- Modify: `wrangler.toml` only if the local Pages build proof requires a configuration adjustment

- [ ] Add development-only dependencies for TypeScript, `tsx`, and Node.js types; retain Node.js `>=20`.
- [ ] Configure strict checking (`strict: true`) and browser output targeting modern ES modules. Add browser type-check/build scripts without changing the existing test commands yet.
- [ ] Add a script that runs `wrangler types` from the checked-in config and include its generated binding types in the type-check. Use the generated Pages/D1 types instead of defining an `Env` type manually.
- [ ] Make the build clean and regenerate only the known generated targets `public/js/`, `public/data/*.js`, and `public/sw.js`; preserve HTML, styles, assets, headers, redirects, and manifest.
- [ ] Run the build, then `npx wrangler pages dev public` locally. Verify that `/`, `/js/pages/login.js`, `/data/courses.js`, `/sw.js`, and a representative `/api/...` route load/resolve as expected.
- [ ] Confirm generated browser JavaScript is ignored by Git and absent from a clean checkout before build.
- [ ] Run `npm run check`; retain all current passing checks.
- [ ] Commit this independently testable tooling/build foundation.

### Task 2: Type shared data and backend contracts

**Files:**
- Create: `src/data/courses.ts`, `src/data/center.ts`
- Modify: `functions/_lib/catalog.js` → `.ts`
- Modify: `functions/_lib/http.js`, `auth.js`, `time.js`, `routes.js`, `users.js`, `students.js`, `money.js`, `attendance.js`, `comms.js`, `settings.js`, `admin.js` → `.ts`
- Modify: `functions/api/[[path]].js` → `.ts`
- Modify: `tsconfig.json`
- Modify: `package.json` test command only as needed to execute the still-`.mjs` test files through `tsx`

- [ ] Move shared catalog/contact values into typed `src/data/` modules; update browser build output and server imports to use the same source of truth.
- [ ] Define shared domain types for roles, statuses, courses, user records, ledger entries, attendance records, API errors, and relevant API payloads/responses. Keep types near the shared model or existing server module that owns the contract.
- [ ] Type Cloudflare `Env`, D1 access, Pages request/context/response handlers, and route table handlers using Cloudflare-provided types.
- [ ] Narrow all untrusted request JSON and database results with existing validators or small explicit guards before treating them as domain types; do not replace runtime validation with type assertions.
- [ ] Keep SQL, route permissions, response status/body shapes, session behavior, and transaction boundaries unchanged.
- [ ] Keep Node test scripts as `.mjs` in this task, but run them through `tsx` so they can load the newly typed `.ts` function modules; Task 4 will convert the script sources themselves.
- [ ] Run `npx tsc --noEmit`, `npm run check`, and `npm run test:e2e`; resolve type errors without weakening strict mode.
- [ ] Commit the typed backend and shared contracts.

### Task 3: Migrate browser modules and service worker

**Files:**
- Move: `public/js/core/*.js` → `src/js/core/*.ts`
- Move: `public/js/admin/*.js` → `src/js/admin/*.ts`
- Move: `public/js/student/*.js` → `src/js/student/*.ts`
- Move: `public/js/pages/*.js` → `src/js/pages/*.ts`
- Move: `public/sw.js` → `src/sw.ts`
- Modify: `public/index.html`, `public/admin-dashboard.html`, `public/student-dashboard.html` only if emitted entry paths need adjustment
- Modify: `scripts/test-format.mjs`, `scripts/test-frontend-lint.mjs`

- [ ] Convert the browser modules while preserving exported names, DOM construction/escaping behavior, event delegation, API calls, and module paths.
- [ ] Type DOM helpers and event/action payloads, UI state, API wrappers, page data, and shared formatting/catalog values. Represent optional API fields as optional and narrow before use.
- [ ] Convert the service worker and preserve its cache versioning, offline behavior, and cache invalidation semantics.
- [ ] Update the browser build to emit the same runtime module graph and verify that no `.ts` source or development-only files are published.
- [ ] Update frontend lint tests so they inspect TypeScript source for forbidden HTML injection/inline behavior and generated/deployed HTML still passes `scripts/check-html`.
- [ ] Run `npm run build`, `npx tsc --noEmit`, `npm run check`, and `npm run test:e2e`; inspect browser console/network results for login, admin, faculty, student, and service-worker flows.
- [ ] Commit the typed browser application.

### Task 4: Migrate test, seed, and maintenance scripts

**Files:**
- Move: `scripts/*.mjs` → `.ts`
- Move: `scripts/lib/*.mjs` → `.ts`
- Modify: `package.json`
- Modify: `README.md`

- [ ] Convert test, E2E, fixture, seed, SQL-check, HTML-check, and route-print scripts to TypeScript. Keep Node-only concerns typed with Node's type definitions; do not introduce runtime dependencies.
- [ ] Update `npm test` and `npm run test:e2e` to execute TypeScript scripts through `tsx`; keep deterministic ordering and nonzero exit codes on failures.
- [ ] Update script-to-script invocations and documented commands (including demo seeding and route printing) from `node …mjs` to `tsx …ts`.
- [ ] Preserve the existing test cases and their coverage of migrations, authorization, route permissions, money, attendance, onboarding, time zones, and frontend lint rules.
- [ ] Run every test script through the new command and verify `npm run check` still passes.
- [ ] Commit the migrated scripts and test harness.

### Task 5: Make CI and every deployment path build before publish

**Files:**
- Modify: `.github/workflows/ci.yml`
- Modify: `.github/workflows/deploy-cloudflare-pages.yml`
- Modify: `package.json`
- Modify: `README.md`
- Modify: `wrangler.toml` only if Task 1's verified build layout requires it

- [ ] Add dependency installation and `npm run build` to the deploy workflow before `wrangler pages deploy public`; retain existing Cloudflare secrets and project name.
- [ ] Make CI run the strict type-check, browser build, and the current SQL/HTML/unit checks from a fresh checkout. Ensure a missing or stale generated file fails CI.
- [ ] Update README architecture/testing/deployment instructions: distinguish TypeScript sources from generated public JavaScript, document the build command, and state that Cloudflare Git integration must run dependency installation plus the build with `public` as output.
- [ ] Verify `npm ci && npm run check` from a clean checkout; verify the deploy command packages generated JS and Pages Functions together without publishing `src/`, `scripts/`, migrations, or secrets.
- [ ] Run `npm run test:e2e` on a fresh local D1 store and verify the checked-in migrations remain unchanged.
- [ ] Commit CI, deployment, and documentation updates.

### Task 6: Final migration audit

**Files:**
- Review: all paths in the source/output map above
- Modify: only migration-related files with missed JavaScript references

- [ ] Search tracked application and tooling paths for remaining `.js`/`.mjs` implementation sources, stale imports, and stale documented `node …mjs` commands. Allow only generated `public/` output and intentional non-source JSON/HTML configuration.
- [ ] Verify a clean checkout can install, type-check, build, pass `npm run check`, pass `npm run test:e2e`, and start `npm run dev` without relying on locally cached generated output.
- [ ] Verify deployed HTML references generated `.js` files, API routes still work, and the service worker does not serve stale JavaScript after deployment.
- [ ] Confirm `migrations/` and API contract snapshots/diffs show no unintended behavior changes.
- [ ] Record the final validation result in the migration PR; do not deploy production or apply remote D1 migrations as part of this code migration.

## Completion Criteria

- Application and project-maintenance source is TypeScript; only generated browser JavaScript is deployed.
- Strict TypeScript checking and all existing SQL, HTML, unit, and E2E checks pass from a clean checkout.
- CI and documented Cloudflare deployment paths build assets before publishing.
- No production runtime dependency, database migration, API behavior change, or secrets exposure is introduced.
