# @neon-pixels/scripts

CI and deploy scripts for Neon Pixels projects. They are command-line tools with no library API. The gates print one line per failure and exit non-zero; `np-should-deploy` fails only on a usage error or when it cannot write `GITHUB_OUTPUT` (see below). None prints environment variables or tokens.

## Install

```sh
pnpm add -D @neon-pixels/scripts
```

## `np-audit-gate`

Audits production dependencies (all dependencies with `--include-dev`) and fails on any high or critical advisory that is not on your reviewed allowlist. Moderate and low advisories are counted in the summary but never fail the gate.

```sh
pnpm exec np-audit-gate
pnpm exec np-audit-gate --allowlist path/to/audit-allowlist.json
pnpm exec np-audit-gate --include-dev
```

Run it from the project root. It picks the package manager from the lockfile (`pnpm-lock.yaml`, `package-lock.json`, or `npm-shrinkwrap.json`) and runs `pnpm audit --prod --json` or `npm audit --omit=dev --json`. A project with no lockfile, or with both kinds, fails.

`--include-dev` audits every dependency, dev dependencies included, with `pnpm audit --json` or `npm audit --json`. Use it for a site whose framework and build tooling are all dev dependencies, so the default scope covers almost nothing. The default scope is unchanged. The allowlist format, expiry, stale-entry reporting, fail-closed handling, and step summary are the same in both modes, and one allowlist file serves both. The printed result and the step summary heading name the audited scope (`production dependencies` or `all dependencies`), so two runs in one workflow can be told apart.

An allowlist entry for an advisory that only exists in a dev dependency is reported as stale in a production-only run, because that run never sees the advisory. In that run the warning says the entry matched nothing in production dependencies and that an `--include-dev` run may still need it, and the step summary heading says the same instead of "safe to remove". Treat it as expected when you run both scopes from one allowlist.

Each attempt at the audit command has 90 seconds. An attempt that times out, hits a registry error, or returns an unusable report is retried twice, after 5 and then 15 seconds, so the worst case is under 5 minutes. When the last attempt fails, the gate fails and says the audit could not run. A report that lists advisories is never retried, and neither is a failure that would repeat (a package manager that is missing or cannot be executed, or output over 64 MB). A timed-out command is killed together with its child processes (on Windows, the command only).

The gate fails closed: empty output, an audit error (registry down), or an unrecognized JSON shape fails instead of passing, an advisory it cannot identify is never allowlisted, and any severity other than info, low, or moderate blocks.

When `GITHUB_STEP_SUMMARY` is set, it appends a severity table, the allowlisted advisories, any stale allowlist entries, and any entries about to expire.

An entry that expires within 14 days is also reported before it starts failing: the gate prints a warning and adds a step summary line with the entry's id (and `package`, if set), its `expires` date, and the days left. Days are counted in UTC calendar days, so `1 day left` is the last day the entry applies. The warning never changes the exit code. An entry that has already expired fails the gate as described under [Allowlist](#allowlist) and is not listed as expiring.

### Allowlist

By default the gate reads `audit-allowlist.json` in the working directory. The file is optional by default; with `--allowlist` it must exist. It is a JSON array, and every entry needs an advisory id, a reason, and an expiry date:

```json
[
  {
    "id": "GHSA-xxxx-xxxx-xxxx",
    "reason": "No patched release exists. Only reachable from build tooling.",
    "expires": "2027-03-01"
  }
]
```

- `id` is the advisory id as the audit reports it (matched case-insensitively).
- `reason` says why it is accepted, so a reviewer can judge it.
- `expires` is a `YYYY-MM-DD` date (UTC). On that date the entry fails the gate until someone re-reviews it and moves the date. An expired entry fails even if it matches nothing.
- `package` (optional, but never blank) limits the entry to the advisory in that package. Without it the entry covers the advisory in every package.
- `buildTimeOnly` (optional, `true` or `false`) records that the package never ships in the built server output. It needs `package` and does not change what the gate allows; `np-check-absent-dependency` reads it to verify the claim.

Unknown fields are rejected, so a typo cannot widen an entry. An entry that no longer matches any high or critical advisory is reported as stale. It does not fail the gate. In an `--include-dev` run the report says to remove it; in a production-only run it only says the entry matched nothing in production dependencies, because an `--include-dev` run may still need it.

## `np-check-absent-dependency`

Fails when a package appears in a build output directory. It backs the claim that an allowlisted advisory is build-time only: the audit gate accepts it, and this check proves the package did not reach the output.

```sh
pnpm exec np-check-absent-dependency .output/server vite
pnpm exec np-check-absent-dependency .output --from-allowlist
pnpm exec np-check-absent-dependency .output --allowlist path/to/audit-allowlist.json other-package
```

The first argument is the output directory, followed by any number of package names (scoped names such as `@scope/name` work). `--from-allowlist` adds the `package` of every entry marked `"buildTimeOnly": true` in `audit-allowlist.json`, and `--allowlist <path>` does the same from another file (which must exist). An allowlist with no such entries checks nothing and passes; no names and no allowlist flag is a usage error, so a wrong invocation cannot pass silently. Names are checked against npm's naming rules.

A bundled copy has no `node_modules/<name>` path, so each file is checked for these signals, and the first hit per package is reported with its file:

- **node_modules path:** a file or directory whose path has a `node_modules/<name>` segment (including pnpm's nested `.pnpm/<name>@x/node_modules/<name>`).
- **package.json name:** a `package.json` whose `name` is exactly the package, wherever it was copied.
- **node_modules reference:** text containing `node_modules/<name>/`, which bundlers leave in region comments, source maps, and error stacks.
- **import specifier:** `from "<name>"`, `import("<name>")`, `import "<name>"`, or `require("<name>")`, with or without a subpath, which means the output loads the package at runtime.

Every signal needs the name followed by a delimiter, so `vite` does not match `vite-plugin-x` or `@scope/vite`. A minified, renamed bundle that keeps none of these markers can still hide a copy, so build with the bundler's module-path comments or source maps kept in the checked directory if you rely on this. A string such as `from "vite"` inside prose or a code sample also counts, and so does a type-only `import type ... from "vite"` quoted in a source map's `sourcesContent`. Files are read as UTF-8, and a file with a NUL byte in its first 8000 characters is treated as binary and not scanned. Symlinks are followed, and a dangling one fails the check. It fails if the directory is missing or empty.

## `np-check-action-pinning`

Fails when a `uses:` in `.github/workflows/*.yml`, `.github/actions/**/action.yml`, or a root `action.yml` is not pinned to a full 40-character commit SHA, or has no trailing version comment such as `# v4.1.0`. Local references (`./...`) are exempt. A `docker://` reference must be pinned to a `@sha256:` digest.

```sh
pnpm exec np-check-action-pinning
```

Run it from the repository root. It fails if it finds no workflow files, so a wrong working directory cannot pass silently.

```yaml
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
```

## `np-check-scripts-version`

Fails when a `scripts-version` input in `.github/workflows/*.yml` or `*.yaml` differs from the installed `@neon-pixels/scripts` version. The reusable workflows install these bins at the exact version named by that input, and Dependabot bumps the dev dependency without touching the workflow, so the two drift unless something compares them.

```sh
pnpm exec np-check-scripts-version
```

Run it from the repository root, in the `ci` job after install. It prints the file, line, found value, and expected value for each mismatch and exits 1. A repository with no `scripts-version` inputs passes. A value that is an expression (`${{ ... }}`) cannot be compared, so it is reported as not checkable and fails the check, as is a multi-line block scalar; write a literal version on one line instead. It also fails if it finds no workflow files, so a wrong working directory cannot pass silently. A bare `scripts-version:` key with no value, or a mapping value (an input declaration in a reusable workflow, including its `default:`), is ignored: only values passed by a caller are compared. The check reads line by line, so a `scripts-version:` line inside a `run: |` script body is read as an input.

```yaml
with:
  scripts-version: 0.9.0
```

## `np-should-deploy`

Decides whether `main` has commits newer than the live Netlify production deploy, for a scheduled deploy workflow. It writes `skip=true` (the commit is already live) or `skip=false` to the file named by `GITHUB_OUTPUT`, and prints the reason.

```sh
pnpm exec np-should-deploy
```

Environment variables, all passed by the workflow:

- `CURRENT_SHA`: the commit on `main` to compare against the live deploy.
- `NETLIFY_SITE_ID` and `NETLIFY_AUTH_TOKEN`: the site and a Netlify personal access token that can read it.
- `GITHUB_EVENT_NAME`: set by GitHub on every step. Inside a reusable workflow it holds the caller's event, so no input is needed.
- `FORCE_DEPLOY`: optional. `true` forces a deploy. `false`, empty, or unset decides as usual.

`FORCE_DEPLOY=true` writes `skip=false`, prints that a forced deploy was asked for, and never calls Netlify. Use it on a scheduled run when your own check knows the live commit must be rebuilt, for example because future-dated content has come due. Only the exact value `true` forces a deploy; any value other than `true`, `false`, or empty is reported in the log and ignored. In `production-deploy-decide.yml` the `force-deploy` input sets it, and the `require-ci-workflow` check still runs. Added in version 1.2.0; older versions ignore it.

A manual run (`GITHUB_EVENT_NAME` of `workflow_dispatch`) always deploys: it writes `skip=false`, prints that a manual run always deploys, and never calls Netlify. This covers a rebuild after a Netlify environment variable change, which does not change the commit. Every other event, and an unset `GITHUB_EVENT_NAME`, is decided as described below. In `production-deploy-decide.yml` the `require-ci-workflow` check still runs on a manual run, because a manual run forces the deploy decision, not the CI gate. Requires a `scripts-version` that includes this change; older versions still skip a manual run when the commit is already live.

The live commit is the one the site's published deploy was built from (`published_deploy.commit_ref` from `GET /sites/{id}`), so a manual rollback or locked auto-publishing is compared against what visitors are served, not the newest ready deploy.

Every uncertain case deploys: a missing variable, a Netlify lookup error, or no published deploy with a recorded commit all give `skip=false`, because a redundant deploy is cheap and a silently skipped one leaves a commit unshipped. It exits 0 either way; it only fails on a usage error such as an unknown flag, or when `GITHUB_OUTPUT` cannot be written.

## `np-verify-netlify-deploy`

Waits for the production deploy a build hook started, and fails unless it reaches `ready` (and, when `EXPECTED_COMMIT_SHA` is set, was built from that commit). A hook answers with an empty body, so the deploy is found by the title the trigger step sent and the time it fired. Failure messages are written as `::error::` workflow annotations with Netlify's text escaped.

```sh
pnpm exec np-verify-netlify-deploy
pnpm exec np-verify-netlify-deploy --timeout-seconds 1800 --interval-seconds 30
```

Environment variables, all passed by the workflow:

- `NETLIFY_SITE_ID` and `NETLIFY_AUTH_TOKEN`: the site and a Netlify personal access token that can read it.
- `NETLIFY_TRIGGER_TITLE` and `NETLIFY_TRIGGERED_AT`: the title sent to the hook and when it was called (ISO 8601). Make the title unique per run (for example include the run id), because a deploy with the same title created up to two minutes earlier would be matched first. A deploy created up to two minutes before that time still counts, to absorb clock skew.
- `EXPECTED_COMMIT_SHA` (optional): the commit that was checked before triggering. The hook builds whatever `main` is when Netlify picks the job up, so a `ready` deploy of any other commit, or one with no recorded commit, fails.
- `NETLIFY_VERIFY_DEPLOY_ID` (optional): verify one known deploy (24 lowercase hex characters) instead of searching by title. The trigger variables are then not needed. The deploy must belong to `NETLIFY_SITE_ID` and be a production deploy. `NETLIFY_SITE_ID` may be the site UUID, the site name, or a domain, the same as when searching by title; when it differs from the deploy's site UUID it is resolved to the UUID with one extra API call (made once per run), and a site that cannot be found fails immediately.

| Flag                 | Default | Meaning                 |
| -------------------- | ------- | ----------------------- |
| `--timeout-seconds`  | `1200`  | Give up after this long |
| `--interval-seconds` | `15`    | Wait between polls      |

`error`, `cancelled`, `rejected`, and `skipped` deploys fail immediately. Transient API errors (5xx, network) are retried until the timeout, and one last poll always runs at the deadline. Both flags take whole seconds from 1 to 21600. A rejected token or an unknown site id fails immediately.

## `np-check-migration-drift`

Run before `drizzle-kit migrate`. Compares the migrations recorded in the database (`drizzle.__drizzle_migrations`) with the journal and refuses to migrate when drizzle would re-run applied DDL or skip a migration forever. drizzle chooses what to run by a timestamp watermark and never compares hashes, so an edited journal `when` or an out-of-order migration is invisible until a deploy fails.

```sh
pnpm exec np-check-migration-drift
pnpm exec np-check-migration-drift --migrations-dir server/db/migrations --database-url-variable DATABASE_URL_UNPOOLED
```

- Reports `unknown-hash` (a recorded migration is not in the journal), `timestamp-drift` (a journal timestamp was raised above the watermark after the migration ran), and `silently-skipped` (an unapplied migration sits at or below the watermark). A journal timestamp lowered below the watermark is harmless and not reported.
- A database with no `drizzle.__drizzle_migrations` table yet is not drift; it passes.
- The migrations directory comes from `--migrations-dir`, then the `MIGRATIONS_DIR` variable, then `server/db/migrations`.
- The database URL is read from an environment variable only (`DATABASE_URL` unless `--database-url-variable` names another), never from an argument, and is never printed, not even in errors.
- It queries over Neon's SQL-over-HTTP endpoint, so it needs a Neon connection string and no database driver. Migration hashes are computed the way drizzle computes them (sha256 of each `.sql` file).

## `np-check-migration-snapshots`

Fails when a drizzle journal entry has no `<NNNN>_snapshot.json` in `meta/`, a snapshot has no journal entry, or a snapshot's `prevId` does not match the id of the snapshot before it (the first must use drizzle's all-zero root id). Any of these makes the next `drizzle-kit generate` diff against a stale base schema.

```sh
pnpm exec np-check-migration-snapshots
pnpm exec np-check-migration-snapshots --migrations-dir server/db/migrations
pnpm exec np-check-migration-snapshots --from 5
```

`--from <idx>` names the first journal `idx` that must have a snapshot, for a repository whose early migrations predate drizzle-kit snapshots. Entries below it are not checked for a snapshot or a `prevId`, and their snapshot files are not reported as orphans. The first checked snapshot's `prevId` must match the id of the snapshot just before it when that file exists and has a readable string `id`, and is accepted as is otherwise (the root id is then not required). Entries at or after `idx` are checked as usual. The value must be a whole number of 0 or more and no greater than the last journal `idx`, or the command exits 1 with a usage error. Without it every entry is checked.

The migrations directory is resolved as for `np-check-migration-drift`. A journal whose `idx` does not match its tag's `NNNN_` prefix, with duplicate `idx` values, or with no entries also fails, so both migration bins expect drizzle-kit's default `index` migration prefix.

## `np-report-lighthouse-failure`

Files a GitHub issue for a failed scheduled Lighthouse run, from a report job that runs after the audit. It reads Lighthouse CI's `.lighthouseci/assertion-results.json` and opens one issue per failing site (grouped by page host), titled `Lighthouse regression on <host>`, labeled `lighthouse-regression` and `p1` (created if missing). If the site already has an open issue it comments on it instead. After a passing run, `--passed` closes every open regression issue.

```sh
pnpm exec np-report-lighthouse-failure
pnpm exec np-report-lighthouse-failure --passed
```

Environment variables, all passed by the workflow:

- `GH_TOKEN`: a token that can manage issues and labels (the `gh` CLI reads it). `gh` must be on the PATH, as it is on GitHub-hosted runners.
- `GITHUB_REPOSITORY`: set by GitHub Actions.
- `RUN_URL` and `HEAD_SHA`: the failed run's URL and commit (required unless `--passed`).
- `BUILD_OUTCOME` (optional): the build step's outcome (`success`, `failure`, `cancelled`, `skipped`), used to say which step failed.

| Flag         | Default                                | Meaning                                                          |
| ------------ | -------------------------------------- | ---------------------------------------------------------------- |
| `--passed`   |                                        | Close open regression issues instead of filing one               |
| `--results`  | `.lighthouseci/assertion-results.json` | Lighthouse CI assertion results                                  |
| `--workflow` | `lighthouse.yml`                       | Workflow file, to link the commits since its last passing run    |
| `--site`     | the repository name                    | Site named when the run failed before any assertion was recorded |

A run that failed before assertions were recorded (a failed build) still files one issue, under the `--site` name. The issue links the commit range since the last successful scheduled run of the workflow.

## `np-sync-templates`

Copies the files a package cannot export (husky hooks, Dependabot config, the base gitleaks config, and the pinned Node version) into the current repository, so they stop drifting between apps.

```sh
pnpm exec np-sync-templates --stack nuxt
pnpm exec np-sync-templates --stack nuxt --check
```

Run it from the repository root. `--stack` is required and is `nuxt`, `vitepress`, or `node`. With `--check` nothing is written: it prints a diff for every file that differs (`-` is the repository's line, `+` the template's) and exits 1, so CI can fail on drift.

The Dependabot config groups every `@neon-pixels/*` update, of any kind, into its own pull request. The `neon-pixels` group is listed first among the npm groups because Dependabot puts a dependency in the first group that matches it; placed after `minor-and-patch`, it would never receive minor or patch bumps.

The `github-actions` entry has a `shared-workflows` group that collects every `neonpixels-studio/packages/*` reference into one pull request. Dependabot names each reusable workflow by its path (`neonpixels-studio/packages/.github/workflows/<file>.yml`) and opens one pull request per path, so without the group every workflow reference moves separately and fails a check that wants them on one SHA. The group is listed before `actions` because Dependabot puts a dependency in the first group that matches it. It has no `update-types`, so major bumps are included too.

It touches only these files, and refuses any path that is a symlink or resolves outside the current directory:

| File                     | Variants                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------- |
| `.nvmrc`                 | none                                                                                    |
| `.gitleaks.toml`         | none                                                                                    |
| `.github/dependabot.yml` | `vitepress` adds the vite and vitepress groups; `nuxt` adds `vitest` and `pinia` groups |
| `.husky/pre-commit`      | none                                                                                    |
| `.husky/pre-push`        | `nuxt` also runs `nuxt prepare` (`NODE_ENV=development`)                                |
| `.husky/post-merge`      | none                                                                                    |
| `.husky/post-checkout`   | none                                                                                    |
| `package.json` `engines` | none; sets `engines.node` and leaves every other field alone                            |

`engines.node` is a range that accepts the version pinned in `.nvmrc`. The Node 22 floor is 22.18.0 because Node runs TypeScript files directly (`node file.ts`) without a flag from that release, and synced projects run `.ts` scripts that way. Odd-numbered releases (Node 23 and 25) are left out on purpose, since they are short-lived and never reach long-term support; the open-ended `>=26.0.0` keeps later majors working without a template change. Tooling that checks `engines` can reject an unsupported Node version (npm and pnpm only warn unless `engine-strict=true` is set in `.npmrc`, which this sync does not manage). The hooks assume npm; the pre-push hooks require the `lint`, `typecheck`, and `test:ci` scripts and run `lint:ci` when the repository has that script and `origin/$BASE_BRANCH` exists (`BASE_BRANCH` defaults to `main`), otherwise `lint`. `lint` must exist because it is the fallback; `lint:ci` is optional. `post-merge` and `post-checkout` run `npm install` when `package.json` or `package-lock.json` changed, so `node_modules` stays current after a pull or a branch switch (`post-merge` alone misses branch switches). `post-checkout` skips the install while a rebase or bisect is in progress, and prints a notice to run `npm install` yourself if dependencies changed. It checks Git's `rebase-merge`, `rebase-apply`, and `BISECT_LOG` state paths, worktrees included, because an install there can rewrite the lockfile and stop the next step. The default merge-backend rebase and a bisect are detected. The checkout `git bisect reset` makes back to the original branch still installs, but `git bisect reset <commit>` skips it. `git rebase --apply` makes its first checkout before Git creates its state directory, so that one checkout still installs. If `npm install` fails in either hook, the hook prints a warning to run `npm install` by hand and exits 0, so a failed install no longer fails the checkout.

### Checking for drift in CI

The `template-drift.yml` reusable workflow runs the check on every pull request. Add a job like this, with your own stack and package manager:

```yaml
jobs:
  template-drift:
    uses: neonpixels-studio/packages/.github/workflows/template-drift.yml@<full-40-character-commit-sha> # main
    permissions:
      contents: read
    with:
      package-manager: npm # or pnpm
      stack: nuxt # or vitepress, node
```

It installs your dependencies from the lockfile with install scripts turned off, then runs `np-sync-templates --check` from the `@neon-pixels/scripts` version the lockfile records, so keep that package in the root `package.json` `devDependencies`. It needs no secrets, and has no registry token for private packages. `node-version-file` (default `.nvmrc`) names the Node version file, which must exist. A Dependabot bump of `@neon-pixels/scripts` that changes a template fails this check until you run `np-sync-templates --stack <stack>` on that branch and commit the result.

#### Files you changed on purpose

The check has no ignore list. What you can do depends on the file:

- **It has a matching section** (see [Repo-specific sections](#repo-specific-sections)): move your lines between that section's `# np-sync:begin` and `# np-sync:end` markers. The sync keeps them and the check passes.
- **`package.json`:** only `engines.node` is compared, so every other field is yours. A different `engines.node` counts as drift.
- **Anything else** (a line outside a section, or a file with no sections, such as `.nvmrc`, `.husky/post-merge`, or `.husky/post-checkout`): the change cannot be kept while the check runs. Revert it, ask for it in the template by opening an issue in `neonpixels-studio/packages`, or leave the workflow out of that repository until the template allows it.

### Repo-specific sections

Lines between `# np-sync:begin <name>` and `# np-sync:end <name>` are kept when the file is synced, and everything else is overwritten. A file that has no markers yet is overwritten whole, so run `--check` and move any lines you want to keep into a section before the first sync. A section the repository does not have yet starts empty from the template. The synced files offer:

- `.gitleaks.toml`: `extra-rules` (more `[[rules]]`) and `repo-allowlists` (whole `[[allowlists]]` entries of your own).
- `.husky/pre-commit` and `.husky/pre-push`: `repo-specific`, for extra steps before the shared ones.
- `.github/dependabot.yml`: `repo-groups` (your own npm `groups` entries, indented six spaces like the template's groups) and `repo-ignores` (your npm `ignore:` list, including the `ignore:` key, indented four spaces; the key lives in the section so an empty section leaves no `ignore: null` behind).

Dependabot puts a dependency in the first group that matches it, and `repo-groups` sits after `neon-pixels` and before `minor-and-patch`. Use it for dependencies that only install together, such as `vitest` with `@vitest/*` (on `node`; `nuxt` and `vitepress` already group it), `eslint` with `typescript-eslint`, `vue` with `vue-tsc` and `@vue/*`, or `tailwindcss` with `@tailwindcss/*`. A group with no `update-types` takes every update, so a major bump of one member opens one pull request with all of them. A version-update group placed after `minor-and-patch` would only ever receive major bumps, because the minor and patch bumps are claimed first. Patterns only apply to scheduled updates, so add a second group with `applies-to: security-updates` for security pull requests. The `vitepress` template already groups `vite`, `vitepress`, `@tailwindcss/vite`, `@vitejs/plugin-vue`, `vitest`, and `@vitest/*` in `vite-vitepress` and `vite-vitepress-security`. Because `repo-groups` comes first, a group of yours that matches one of those packages takes it away from them, so keep those packages out of your groups on that stack (or add `exclude-patterns` for them). The `nuxt` template likewise groups `vitest` with `@vitest/*` (`vitest`, `vitest-security`) and `pinia` with `@pinia/nuxt` (`pinia`, `pinia-security`), so remove any `vitest` or `pinia` group of your own from `repo-groups` before syncing (a second group with the same name is invalid YAML); the groups sit after `repo-groups` and before `minor-and-patch`. Never reuse a template group name (`neon-pixels`, `minor-and-patch`, on `vitepress` also `vite-vitepress` and `vite-vitepress-security`, and on `nuxt` also `vitest`, `vitest-security`, `pinia`, and `pinia-security`): the sync does not parse the section, and a duplicate key is invalid YAML.

Broken markers (unclosed, nested, duplicated, or unmatched) and sections with content that the template does not know stop the sync with an error before anything is written, so lines inside a section are never dropped.

#### Gitleaks allowlists

The synced `.gitleaks.toml` uses `[[allowlists]]` and has no `[allowlist]` table: gitleaks deprecated the single table and refuses to load a file that has both forms. The template has two entries. The first covers `.env.example`, `.env.sample`, and `*.example` files, and exempts a finding there only when the file path matches and the secret itself looks like a placeholder: an angle-bracket, brace, or `${VAR}` placeholder, a value containing `your`, `example`, `changeme`, `placeholder`, `dummy`, `fake`, `redacted`, or a run of four `x`, or a secret that is only the word `test`, `password`, or `postgres` (the password in `test:test@localhost`). It names the `clerk-secret-key`, `stripe-access-token`, `postgres-connection-string-with-credentials`, and `generic-api-key` rules (gitleaks 8.30.1 ignores `regexes` in an entry that has `paths` but no `targetRules`), so every other rule scans those files with no exemption (the Postgres rule now takes the password as its secret, so a placeholder user or host cannot hide a real password, and a `regexes` entry for that rule matches the password only), and a working key pasted into a sample file is reported. The second entry exempts fixture directories (`fixture`, `fixtures`, `__fixtures__`, `test-fixture`, `test-fixtures`) only under a test root: `test/`, `tests/`, `__tests__/`, `e2e/`, `spec/`, or `.vitepress/tests/`. A directory named `fixtures` anywhere else is scanned. Put every allowlist of your own in the `repo-allowlists` section as a whole `[[allowlists]]` entry, so it keeps its own `targetRules`, `paths`, `regexes`, `commits`, and `condition`. Needs gitleaks 8.25.0 or newer: that release added global `[[allowlists]]`, and an older gitleaks ignores them without an error, so a local scan flags files that CI allows. Verified against gitleaks 8.30.1, the version `gitleaks.yml` installs. The synced pre-commit hook passes `--redact --verbose`, so a blocked commit shows the file, line, and rule without printing the secret.

An entry for a synthetic secret limited to one path and one value for the rules that match it (a `sk_test_` key matches the Clerk rule, gitleaks' default Stripe rule, and, once those are exempt, the generic API key rule, so list all three). Prefer this form over a path-only entry:

```toml
# np-sync:begin repo-allowlists
[[allowlists]]
description = "Documented sample key in one test helper"
targetRules = ["clerk-secret-key", "stripe-access-token", "generic-api-key"]
condition = "AND"
paths = ['''^tests/helpers/session\.ts$''']
regexes = ['''^sk_test_example[a-z]*$''']
# np-sync:end repo-allowlists
```

An extra allowlisted path for every rule:

```toml
# np-sync:begin repo-allowlists
[[allowlists]]
description = "Mock data"
paths = ['''(^|/)mocks/''']
# np-sync:end repo-allowlists
```

Upgrading from the older template: it had an `allowlist` section that took bare keys (`commits = [...]`, `regexes = [...]`) for the `[allowlist]` table. The sync stops with an error while that section still has lines in it, and writes nothing. Move those lines into a `[[allowlists]]` entry (add a `description`; if your old lines relied on `condition = "AND"` with the template's `paths`, copy those `paths` into the entry, because they no longer share a table) between `# np-sync:begin repo-allowlists` and `# np-sync:end repo-allowlists` lines, delete the old `# np-sync:begin allowlist` and `# np-sync:end allowlist` lines, and run the sync again. Lines in `repo-allowlists` that are not whole `[[allowlists]]` entries are rejected too, because bare keys would attach to the template's own entry. A bare-key section that is empty is replaced by the new section automatically.
