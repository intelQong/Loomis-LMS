# Task 1 Report: TypeScript tooling and browser build foundation

## Result

Established a strict TypeScript toolchain and a reproducible browser build while preserving the static site URLs, native ES modules, Pages Functions, and local API behavior.

The existing browser JavaScript and shared data were moved unchanged from `public/` into `src/`. TypeScript now emits browser assets into the same `public/js/`, `public/data/*.js`, and `public/sw.js` paths. The Pages catalog import now points at the shared source data; no route, API, authentication, permission, ledger, migration, or Wrangler configuration behavior was changed.

## Changes

- Added `tsconfig.json` with `strict: true`, including Wrangler-generated bindings and future TypeScript source.
- Added `tsconfig.browser.json` for ES2022 native modules and strict checking of future TypeScript browser source. Current JavaScript remains accepted during this foundation step.
- Added `scripts/build.mjs`; it generates Wrangler types, runs both type checks, removes only the three known generated targets, then emits browser assets.
- Added `types:cloudflare`, `check:types`, `check:browser`, `compile:browser`, and `build` npm scripts.
- Added development-only `typescript`, `tsx`, and `@types/node`; Node remains `>=20`, with no runtime dependencies.
- Generated and included `worker-configuration.d.ts` using `wrangler types --config wrangler.toml`. It declares the configured D1 binding; no hand-written `Env` type was added.
- Added ignore rules for generated browser JavaScript.
- Moved the current browser modules, service worker, and shared data to `src/` without editing their contents. Updated `functions/_lib/catalog.js` to import the shared source data.
- Left `wrangler.toml`, HTML, styles, assets, headers, redirects, manifest, migrations, and existing test command definitions unchanged.

## Validation

- `npm ci` — passed; installed 44 packages. npm reported 6 audit findings in the development dependency tree (1 low, 5 high).
- `npm run build` — passed; Wrangler generated binding types, both type-check commands passed, and browser output compiled.
- Confirmed generated browser paths were absent before the build and absent from the Git index (0 tracked generated paths). After build, all three output patterns match `.gitignore`.
- `npm run check` — passed: SQL migrations (14 files), HTML parsing, and all 10 existing test scripts.
- `npm ls --omit=dev --depth=0` — passed; no production/runtime dependencies.
- `npm audit --omit=dev --audit-level=low` — passed; 0 production dependency vulnerabilities.
- Local `npx wrangler pages dev public` smoke test after applying local D1 migrations: `/`, `/js/pages/login.js`, `/data/courses.js`, `/sw.js`, and `/api/settings/maintenance` all returned HTTP 200. The API returned `{"enabled":false}`.
- Ran `scripts/e2e-test.mjs` directly against a separate local Pages server and isolated local D1 store, avoiding the wrapper's temporary-directory behavior: all 45 E2E verification checks passed. The isolated E2E database was removed afterward. No remote D1 commands or deployments were run.
- `npx wrangler types --config wrangler.toml --check` — passed; the generated bindings are up to date.
- `git diff --check` on authored files is clean. The generated Wrangler declaration contains four upstream trailing-space lines, which were retained so the file stays identical to Wrangler output.

## Self-review and concerns

The build cleans only generated browser paths and leaves the rest of `public/` intact. Browser entry URLs and imports remain `.js`; emitted output contains no `.ts` files. The source-data import change was required because generated public assets are no longer checked in. Local API behavior was verified against migrated local D1. As scoped, the current application is still JavaScript, so `checkJs` remains disabled; the strict compiler configuration applies as the later migration converts files to TypeScript.

The only concern is the development dependency audit result: `npm ci` reports 6 findings (1 low, 5 high), while the production dependency audit is clean and the project has no runtime dependencies. No unrelated dependency upgrades were made to address these findings.
