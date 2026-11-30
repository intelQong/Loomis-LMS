# Task 4 report: Node script migration

**Status:** Complete

**Branch:** `migrate/typescript-scripts`

**Base:** `57339b27673c627a99b2cce5f69040ce9a7b08bc`
**Commit:** `5383e3ca5cb5af06572773f9f06c83bd3e1479c0` — `Migrate Node scripts to TypeScript`

## Implementation

- Migrated all 20 `scripts/*.mjs` and `scripts/lib/*.mjs` files to `.ts`, including the two frontend tests updated by Task 3.
- Added strict types for the SQLite-backed D1 test harness, fixtures, and script/test inputs. Node SQLite types come from `node:sqlite` and `@types/node`; no runtime dependencies were added.
- Updated package commands to run scripts with `tsx`, type-check the scripts as part of `npm run check`, preserve C-locale test ordering, and stop on the first failure. Set the Node engine floor to `>=22.13.0`, matching the local `node:sqlite` requirement.
- Updated README commands and source paths for TypeScript, demo seeding, route printing, and the build/check/E2E workflow.
- Fixed the E2E attendance date to use `CENTER_TZ` (default `Asia/Dhaka`), matching the timezone bound into the local Wrangler server. The E2E runner uses and cleans the ignored project-local `.build/e2e` database instead of an OS temporary directory.

## Validation

- `npm ci` — passed; dependency versions were not changed.
- `npm run build` — passed, including generated Cloudflare types, strict type-checking, browser type-checking, and browser compilation.
- `npm run check` — passed: JavaScript syntax, all 14 SQL migrations, HTML checks, and all 11 `scripts/test-*.ts` tests.
- `npm run test:e2e` — passed all 45 verification checks.
- `npx tsx scripts/print-routes.ts` — passed.
- Confirmed E2E scratch data was removed, no E2E Wrangler process remained, and no CI workflow was changed.

## Notes

- The original JavaScript checkout was not modified; no deployment, push, production command, or remote D1 operation was performed.
- The pre-existing untracked `docs/superpowers/plans/2026-11-30-javascript-to-typescript-migration.md` in this worktree was left untouched and excluded from the commit.
- `npm ci` reported 6 dependency audit advisories (1 low, 5 high); no dependency versions were changed as part of this task.

## Review round 1 fix: Node SQLite support floor

**Finding:** Node 22.5 through 22.12 require `--experimental-sqlite` for `node:sqlite`; the migrated check/test commands do not pass that flag.

**Resolution:** Raised the project Node requirement to `>=22.13.0` in `package.json` and the lockfile, and updated the README to Node 22.13+. No workflow files were changed; the supported range no longer needs `--experimental-sqlite`.
**Validation runtime:** `node --version` printed `v22.23.5`.

### Affected script check

Command:

```text
npm run check:sql
```

Exact output:

```text
> loomis-lms@1.0.0 check:sql
> NODE_OPTIONS=--disable-warning=ExperimentalWarning tsx scripts/check-sql.ts

migrations ok (14 files)
```

### Full check

Command:

```text
npm run check
```

Exact output:

```text
> loomis-lms@1.0.0 check
> npm run check:types && npm run check:js && npm run check:sql && npm run check:html && npm test


> loomis-lms@1.0.0 check:types
> tsc --noEmit --project tsconfig.json


> loomis-lms@1.0.0 check:js
> for f in $(find functions public -type f -name '*.js'); do node --check "$f" || exit 1; done


> loomis-lms@1.0.0 check:sql
> NODE_OPTIONS=--disable-warning=ExperimentalWarning tsx scripts/check-sql.ts

migrations ok (14 files)

> loomis-lms@1.0.0 check:html
> tsx scripts/check-html.ts

HTML parse ok

> loomis-lms@1.0.0 test
> export LC_ALL=C; for f in scripts/test-*.ts; do NODE_OPTIONS=--disable-warning=ExperimentalWarning tsx "$f" || exit 1; done

attendance ok
auth ok
format ok
frontend lint ok (45 source and generated files, 0 legacy pending)
migration ok
money ok
onboarding ok
record guards ok
routes ok
super admin gating ok
time ok
```
