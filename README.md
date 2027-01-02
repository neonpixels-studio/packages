# packages

Public `@neon-pixels` packages, shared across Neon Pixels apps. A pnpm workspace: every package lives in `packages/*` and is versioned on its own.

## Requirements

- Node.js `26.13.1` (see `.nvmrc`; `engines.node` is the supported floor)
- pnpm, pinned by `packageManager` in `package.json`. [Install pnpm](https://pnpm.io/installation); Node 25+ no longer ships Corepack, so on older Node you can instead run `corepack enable`.
- [gitleaks](https://github.com/gitleaks/gitleaks#installing) (optional) for the local pre-commit secret scan. CI always runs it.

## Setup

```sh
pnpm install
```

This also installs the Husky git hooks.

## Commands

| Command          | What it does                                         |
| ---------------- | ---------------------------------------------------- |
| `pnpm lint`      | Prettier check and ESLint                            |
| `pnpm lint:fix`  | Prettier write and ESLint fix                        |
| `pnpm typecheck` | `tsc` for the root, then every package's `typecheck` |
| `pnpm test`      | Vitest in watch mode                                 |
| `pnpm test:ci`   | Vitest single run over the root and every package    |
| `pnpm build`     | Every package's `build` script                       |

## Hooks

- `pre-commit`: gitleaks scan of staged changes (skipped with a notice if gitleaks is not installed)
- `pre-push`: `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`
- `post-merge`: reminds you to run `pnpm install` when `package.json` or `pnpm-lock.yaml` changed

## CI

`.github/workflows/ci.yml` runs on pull requests, pushes to `main`, and manual dispatch: a `ci` job (frozen install, lint, typecheck, test, build), a `changeset-check` job (pull requests only), a `release-dry-run` job, and the two reusable workflows below (secret scan and production dependency audit). Every action is pinned to a full commit SHA; a test enforces it.

## Reusable workflows

Five workflows are callable from other repositories with `workflow_call`. All declare `contents: read` at the workflow level and add other permissions only on the job that needs them. `gitleaks.yml` and `dependency-audit.yml` need no secrets; `production-deploy.yml` and `lighthouse.yml` are described [below](#production-deploy-and-lighthouse), and `e2e-neon.yml` [after that](#end-to-end-tests-on-a-neon-branch).

- `gitleaks.yml`: scans the pull request commit range (or the full history on any other event) with the caller's `.gitleaks.toml` (required in the repository root), using a pinned, checksum-verified gitleaks. No inputs.
- `dependency-audit.yml`: runs `np-audit-gate` from the published [`@neon-pixels/scripts`](packages/scripts/README.md) against the caller's lockfile. It does not install the caller's dependencies. The lockfile must match `package-manager`. By default it audits production dependencies only; set `include-dev` to audit every dependency (`np-audit-gate --include-dev`). The step summary heading and the printed result name the audited scope. `include-dev` needs a `scripts-version` that has the flag (0.4.0 or later).

| Input (`dependency-audit.yml`) | Required | Meaning                                                         |
| ------------------------------ | -------- | --------------------------------------------------------------- |
| `package-manager`              | yes      | `npm` or `pnpm` (pnpm needs `packageManager` in `package.json`) |
| `node-version-file`            | no       | File naming the Node version, default `.nvmrc`                  |
| `scripts-version`              | yes      | Exact `@neon-pixels/scripts` version the gate runs from         |
| `include-dev`                  | no       | Boolean, default `false`. `true` audits all dependencies        |

### Production deploy and Lighthouse

- `production-deploy.yml`: a scheduled Netlify production deploy in one call. It skips when the commit is already live (`np-should-deploy`), calls the site's build hook, and waits for that exact deploy to be `ready` and built from the same commit (`np-verify-netlify-deploy`). It only runs on `main`: a run dispatched from another ref does nothing. The trigger and verify steps never overlap between runs of the same repository: a second run waits for the first, which is never cancelled (GitHub keeps one waiting run, so a third replaces it and the replaced run reports as cancelled). The decision runs before that queue, so two overlapping runs can both decide to deploy the same commit and the second then deploys it again; set a non-cancelling workflow-level `concurrency` in the caller to prevent that. A failed or cancelled deploy opens one `deploy-failure` issue (later failures comment on it), and a later verified deploy closes it. The schedule stays in the caller, because cadence differs by site. Anything that must pass before a deploy (CI, an e2e gate) is a job in the caller that the deploy job `needs`. It is `production-deploy-decide.yml` and `production-deploy-trigger.yml` called back to back, so its calling job (and any existing caller) must also grant `actions: read`, which the decide call requests.
- `production-deploy-decide.yml` and `production-deploy-trigger.yml`: the two halves of `production-deploy.yml`, for a site that must run its own job between the decision and the deploy (database migrations, for example). The decide workflow runs `np-should-deploy` and, when `require-ci-workflow` is set and the commit will deploy, requires the newest `push` or `workflow_dispatch` run of that workflow file for the commit to have succeeded (a missing run, a run still in progress, and an API error all fail; `pull_request` runs never count). A commit that CI never runs on (path filters, `[skip ci]`, or a push event GitHub never delivered) has no run, so it blocks the deploy until a later commit does, or until you run CI by hand on `main` when the CI workflow has a `workflow_dispatch` trigger. It outputs `skip` (`true` or `false`) and `sha`; from any ref other than `main` the job does not run and both outputs are empty. The trigger workflow refuses to run unless `main` still points at `expected-sha`, fires the build hook with a title unique to the run (each call has a connection and a total time limit, and only a DNS or connection failure is retried, up to three attempts; a timeout or an HTTP error response is not, because Netlify may already have queued the build), verifies the deploy against `expected-sha`, and manages the failure issue as above. When `pre-deploy-result` is anything but `success` it triggers nothing and counts as a failed deploy: the failure issue says the pre-deploy job did not succeed.
- `lighthouse.yml`: installs and builds the caller's project, then runs `lhci autorun` with the caller's own config file, using the caller's own installed `@lhci/cli` (found at the repository root's `node_modules/.bin/lhci`; so the Lighthouse version is the one in the caller's lockfile, and bumping that dependency moves the audit). A caller with no `@lhci/cli` installed gets a pinned fallback version (its dependencies are not locked, so installing `@lhci/cli` yourself is the reproducible choice), and the run logs which version ran. Thresholds, URLs, and how the build is served live in that file (the workflow has no threshold inputs). On a scheduled run, or a non-pull-request run on the default branch, a failing audit files one `lighthouse-regression` issue per site and a passing audit closes the open ones (`np-report-lighthouse-failure`).

| Input (`production-deploy.yml`) | Required | Meaning                                                                                                      |
| ------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------ |
| `scripts-version`               | yes      | Exact `@neon-pixels/scripts` version the bins run from                                                       |
| `node-version-file`             | no       | File naming the Node version, default `.nvmrc`                                                               |
| `failure-assignee`              | no       | GitHub login to assign the `deploy-failure` issue to, default none                                           |
| `force-deploy`                  | no       | `true` deploys even when the commit is already live, default `false`. Needs `scripts-version` 1.2.0 or later |

| Secret (`production-deploy.yml`) | Meaning                                              |
| -------------------------------- | ---------------------------------------------------- |
| `NETLIFY_BUILD_HOOK_URL`         | Build hook URL for branch `main`                     |
| `NETLIFY_AUTH_TOKEN`             | Netlify personal access token that can read the site |
| `NETLIFY_SITE_ID`                | The production site's id                             |

| Input (`production-deploy-decide.yml`) | Required | Meaning                                                                                                          |
| -------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------- |
| `scripts-version`                      | yes      | Exact `@neon-pixels/scripts` version the bins run from                                                           |
| `node-version-file`                    | no       | File naming the Node version, default `.nvmrc`                                                                   |
| `require-ci-workflow`                  | no       | Bare file name (`ci.yml`) of a workflow whose newest push or `workflow_dispatch` run for the commit must succeed |
| `force-deploy`                         | no       | `true` deploys even when the commit is already live, default `false`. Needs `scripts-version` 1.2.0 or later     |

The decide workflow takes the secrets `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID`. Its `skip` and `sha` outputs feed the trigger workflow.

| Input (`production-deploy-trigger.yml`) | Required | Meaning                                                                     |
| --------------------------------------- | -------- | --------------------------------------------------------------------------- |
| `scripts-version`                       | yes      | Exact `@neon-pixels/scripts` version the bins run from                      |
| `node-version-file`                     | no       | File naming the Node version, default `.nvmrc`                              |
| `expected-sha`                          | yes      | The commit to deploy: 40 hex characters, the decide workflow's `sha` output |
| `pre-deploy-result`                     | no       | `needs.<job>.result` of your job that runs first, default `success`         |
| `failure-assignee`                      | no       | GitHub login to assign the `deploy-failure` issue to, default none          |

`failure-assignee` takes one login. A value that is not a valid login, or one GitHub rejects, is skipped with a warning and the issue is still filed unassigned. When a failure issue is already open, it is assigned only if nobody is assigned yet, so a person's choice is never replaced. `production-deploy.yml` passes it through to the trigger workflow unchanged.

The trigger workflow takes all three secrets above.

`force-deploy` is for a caller whose own check knows the live commit must be rebuilt, for example because future-dated content has come due. Pass it from a job output, such as `force-deploy: ${{ needs.check.outputs.due == 'true' }}`. The `require-ci-workflow` check still runs on a forced deploy. In `production-deploy-decide.yml` it sets `FORCE_DEPLOY` for `np-should-deploy`, so `skip` is `false`; a `scripts-version` older than 1.2.0 ignores it without failing, so a live commit is still skipped. `production-deploy.yml` passes it to its decide call, so the same version requirement applies there.

| Input (`lighthouse.yml`) | Required | Meaning                                                              |
| ------------------------ | -------- | -------------------------------------------------------------------- |
| `package-manager`        | yes      | `npm` (`npm ci`) or `pnpm` (frozen lockfile, needs `packageManager`) |
| `node-version-file`      | no       | File naming the Node version, default `.nvmrc`                       |
| `build-script`           | no       | `package.json` script that builds the site, default `build`          |
| `config-path`            | no       | Lighthouse CI config in the caller, default `./lighthouserc.cjs`     |
| `scripts-version`        | yes      | Exact `@neon-pixels/scripts` version for the report bin              |

| Secret (`lighthouse.yml`) | Required | Meaning                                                                                             |
| ------------------------- | -------- | --------------------------------------------------------------------------------------------------- |
| `DOTENV_PRIVATE_KEY_E2E`  | no       | dotenvx private key for `.env.e2e`, for a build that decrypts its environment file. Build step only |

`DOTENV_PRIVATE_KEY_E2E` is set as an environment variable on the build step only: not the install step, Lighthouse CI, the artifact upload, or the report job. A caller that passes no secret gets the variable set to an empty string, which dotenvx treats as no key. The key is available only while building, so `startServerCommand` in your Lighthouse config cannot decrypt `.env.e2e`; anything the server needs at runtime must be baked in by the build. Anything the build writes to disk, prints to the log, or inlines into the bundle is visible to later steps, to anyone who can read the run's logs, and to the uploaded Lighthouse reports; GitHub masks only the key, not the values it decrypts, so use a key whose `.env.e2e` values are safe for that. Runs from forks on `pull_request`, and Dependabot runs without a matching Dependabot secret, receive no secrets, so have the build script fail on a missing key (for example `dotenvx run --strict`) or skip the job for those actors. Do not call this workflow from `pull_request_target` or `workflow_run` with the PR head checked out, since those runs receive the key alongside untrusted code. Put build variables that are not secret (a server preset, the site URL for the audited port) in the caller's own `package.json` script and point `build-script` at it.

The reports are uploaded as the `np-lighthouse-assertion-results-reports` artifact (7 days), also when the audit fails. Anyone who can download the run's artifacts can read them, and they record the settings your config passes to Lighthouse (including `collect.settings.extraHeaders`), the URLs the page requested, and screenshots of it, so keep secrets out of all of these.

`scripts-version` must be a release that contains the bins the workflow runs (`np-should-deploy` and `np-verify-netlify-deploy` for the deploy, `np-report-lighthouse-failure` for Lighthouse).

A reusable workflow cannot hold more permissions than its caller grants, so the calling job must grant `issues: write` for the failure issues. Pass secrets by name, never with `secrets: inherit`. The deploy call also needs a caller-owned schedule:

```yaml
name: Weekly production deploy

on:
  schedule:
    - cron: "0 14 * * 1" # Mondays 14:00 UTC; the cadence is yours to choose
  workflow_dispatch:

permissions:
  contents: read

jobs:
  deploy:
    uses: neonpixels-studio/packages/.github/workflows/production-deploy.yml@<full-40-character-commit-sha> # main
    permissions:
      contents: read
      issues: write
    with:
      scripts-version: 1.0.0
    secrets:
      NETLIFY_BUILD_HOOK_URL: ${{ secrets.NETLIFY_BUILD_HOOK_URL }}
      NETLIFY_AUTH_TOKEN: ${{ secrets.NETLIFY_AUTH_TOKEN }}
      NETLIFY_SITE_ID: ${{ secrets.NETLIFY_SITE_ID }}
```

To run your own job between the decision and the deploy, call the two halves yourself:

```yaml
name: Weekly production deploy

on:
  schedule:
    - cron: "0 14 * * 1"
  workflow_dispatch:

permissions:
  contents: read

# Your own group, never one of the names listed below. Never cancel: the split
# run is no longer covered by a single job-level group, so a second run must
# queue behind the first instead of killing it between the hook and the verify.
concurrency:
  group: weekly-production-deploy
  cancel-in-progress: false

jobs:
  decide:
    uses: neonpixels-studio/packages/.github/workflows/production-deploy-decide.yml@<full-40-character-commit-sha> # main
    permissions:
      contents: read
      actions: read # always required: the decide job requests it, even without require-ci-workflow
    with:
      scripts-version: 1.0.0
      require-ci-workflow: ci.yml
    secrets:
      NETLIFY_AUTH_TOKEN: ${{ secrets.NETLIFY_AUTH_TOKEN }}
      NETLIFY_SITE_ID: ${{ secrets.NETLIFY_SITE_ID }}

  migrate:
    needs: decide
    if: needs.decide.outputs.skip == 'false'
    runs-on: ubuntu-latest
    steps: [] # your own work, such as applying database migrations

  deploy:
    needs: [decide, migrate]
    if: ${{ !cancelled() && needs.decide.outputs.skip == 'false' }}
    uses: neonpixels-studio/packages/.github/workflows/production-deploy-trigger.yml@<full-40-character-commit-sha> # main
    permissions:
      contents: read
      issues: write
    with:
      scripts-version: 1.0.0
      expected-sha: ${{ needs.decide.outputs.sha }}
      pre-deploy-result: ${{ needs.migrate.result }}
    secrets:
      NETLIFY_BUILD_HOOK_URL: ${{ secrets.NETLIFY_BUILD_HOOK_URL }}
      NETLIFY_AUTH_TOKEN: ${{ secrets.NETLIFY_AUTH_TOKEN }}
      NETLIFY_SITE_ID: ${{ secrets.NETLIFY_SITE_ID }}
```

Two conditions matter. `needs.decide.outputs.skip == 'false'` (not `!= 'true'`) keeps everything from running when the decide job did not run at all (a ref other than `main`), because both outputs are then empty. `!cancelled()` on the deploy job lets it run after a failed `migrate` job so that `pre-deploy-result` reaches the trigger workflow, which then opens the failure issue instead of leaving a red run nobody reads. Without it, a failed migration would silently skip the deploy job. A decide job that fails (a missing secret, a red CI run) leaves `skip` empty, so this example's deploy job is skipped and files no issue; to file one, use `if: ${{ !cancelled() && (needs.decide.result == 'failure' || needs.decide.outputs.skip == 'false') }}` and pass `pre-deploy-result: ${{ needs.decide.result == 'success' && needs.migrate.result || needs.decide.result }}`, as `production-deploy.yml` does. Because decide runs outside the trigger workflow's concurrency group, two overlapping runs can both decide to deploy the same commit; the second then queues behind the first and deploys it again.

```yaml
name: Lighthouse

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

permissions:
  contents: read

jobs:
  lighthouse:
    uses: neonpixels-studio/packages/.github/workflows/lighthouse.yml@<full-40-character-commit-sha> # main
    permissions:
      contents: read
      issues: write
    with:
      package-manager: pnpm
      node-version-file: .nvmrc
      build-script: build
      config-path: ./lighthouserc.cjs
      scripts-version: 1.0.0
    # Optional: only for a build that decrypts a dotenvx environment file.
    secrets:
      DOTENV_PRIVATE_KEY_E2E: ${{ secrets.DOTENV_PRIVATE_KEY_E2E }}
```

The calling workflow's own `concurrency` group must not be named `np-production-deploy-<owner>/<repo>`, `np-deploy-failure-issue-<owner>/<repo>`, or `np-lighthouse-report-<owner>/<repo>`, which the reusable workflows' jobs use. The trigger workflow holds the first two (with `cancel-in-progress: false`, so a deploy is never killed between the hook call and the verify step).

Pin the workflow to a full commit SHA of this repository, with the release or date in a trailing comment:

```yaml
jobs:
  gitleaks:
    uses: neonpixels-studio/packages/.github/workflows/gitleaks.yml@<full-40-character-commit-sha> # main
    permissions:
      contents: read

  dependency-audit:
    uses: neonpixels-studio/packages/.github/workflows/dependency-audit.yml@<full-40-character-commit-sha> # main
    permissions:
      contents: read
    with:
      package-manager: pnpm
      node-version-file: .nvmrc
      scripts-version: 1.0.0
```

To audit production dependencies and all dependencies, call the workflow twice from one caller. Both runs read the same `audit-allowlist.json`, and the summary headings tell them apart. An allowlist entry for a dev-only advisory shows as stale in the production run, which never sees that advisory; that warning does not fail the run.

```yaml
dependency-audit-production:
  uses: neonpixels-studio/packages/.github/workflows/dependency-audit.yml@<full-40-character-commit-sha> # main
  permissions:
    contents: read
  with:
    package-manager: pnpm
    scripts-version: 1.0.0

dependency-audit-all:
  uses: neonpixels-studio/packages/.github/workflows/dependency-audit.yml@<full-40-character-commit-sha> # main
  permissions:
    contents: read
  with:
    package-manager: pnpm
    scripts-version: 1.0.0
    include-dev: true
```

To receive updates, enable Dependabot's `github-actions` ecosystem in the consumer's `.github/dependabot.yml`. It treats a reusable workflow `uses:` line like any action and opens a pull request moving the SHA:

```yaml
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
```

Dependabot does not see `scripts-version`, because it is a plain input. Bump it by hand when a new `@neon-pixels/scripts` is published. This repository's own `ci.yml` calls both workflows by path, so every pull request exercises its own changes.

The publish step of the release stays in `release.yml`: npm trusted publishing matches the calling workflow's filename, so it can never move into a reusable workflow.

### End-to-end tests on a Neon branch

`e2e-neon.yml` runs a project's Playwright suite against a Neon database branch created for that run. In one job it checks out the caller (`persist-credentials: false`), sets up Node from the version file with the npm cache, runs `npm ci` (with `HUSKY=0`), installs Chromium, creates a branch named `ci-<run id>-<run attempt>`, applies migrations with `npx --no -- drizzle-kit migrate` (or the `migrate-script` you name) over the direct (non-pooled) connection string, runs `npm run e2e` against the pooled one, uploads `playwright-report/` and `e2e/report/` when the tests fail, and always deletes the branch.

| Input (`e2e-neon.yml`) | Required | Meaning                                                                                                                                                                                         |
| ---------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node-version-file`    | no       | File naming the Node version, default `.nvmrc`                                                                                                                                                  |
| `parent-branch`        | no       | Neon branch to fork from, default empty (the project's default branch). Looked up by exact name; the run fails with an error if it does not exist. Letters, digits, `.`, `_`, `-`, and `/` only |
| `branch-expiry-hours`  | no       | Hours after creation at which Neon deletes the branch by itself, default `3`. A whole number from 1 to 720 (Neon's 30 day maximum). Keep it above the job's runtime                             |
| `migrate-script`       | no       | `package.json` script to run in place of `npx --no -- drizzle-kit migrate`, default empty. It must exist                                                                                        |

| Secret (`e2e-neon.yml`)  | Required | Meaning                                                                              |
| ------------------------ | -------- | ------------------------------------------------------------------------------------ |
| `DOTENV_PRIVATE_KEY_E2E` | yes      | dotenvx private key for `.env.e2e`, which holds `NEON_API_KEY` and `NEON_PROJECT_ID` |

The package manager, browser, test command, and timeouts are fixed, and there is no input for extra environment variables or Playwright flags: a variable the tests need belongs in the project's Playwright `webServer.env`, and flags belong in its `playwright.config.ts`.

The calling project must provide:

- npm (a `package-lock.json`), a Node version file, and `@dotenvx/dotenvx` installed (the workflow runs it with `npx --no`, so it never fetches a package that is not in the project).
- An encrypted `.env.e2e` holding `NEON_API_KEY` and `NEON_PROJECT_ID`, decrypted with the one secret `DOTENV_PRIVATE_KEY_E2E`.
- An `e2e` script (`dotenvx run -f .env.e2e -- playwright test`) that reads the database from `E2E_DATABASE_URL`. A value already in the environment wins over the file, so the branch URL the workflow sets overrides it.
- A `drizzle.config.ts` that prefers `E2E_DATABASE_URL`, so `drizzle-kit migrate` targets whatever that variable names. With `migrate-script`, the script must read that variable instead.
- `@playwright/test` and `drizzle-kit` installed (`drizzle-kit` is not needed when `migrate-script` runs something else), Chromium as the only browser, and an HTML report written to `playwright-report/` (Playwright's default, which [`@neon-pixels/playwright-preset`](packages/playwright-preset) keeps) or `e2e/report/`.

`DOTENV_PRIVATE_KEY_E2E` is set only on the three steps that decrypt `.env.e2e`: creating the branch, running the tests, and deleting the branch. It is not set on the install, browser install, migrate, or upload steps. The Neon API key, the project id, and both connection strings are masked in the log before they can be written to an output or printed, and a failed Neon response is printed without its connection strings. The run fails, rather than passing with zero specs run, when the key is empty, when `NEON_API_KEY` or `NEON_PROJECT_ID` is missing from `.env.e2e`, or when `dotenvx` hands back raw `encrypted:` ciphertext (a wrong key).

By default the migrate step runs `npx --no -- drizzle-kit migrate`, which fails when `drizzle-kit` is not installed rather than fetching it from the registry. Set `migrate-script` to run your own migration runner, or a drift check followed by the migration, with `npm run` in its place. The script gets the branch's direct connection string as `E2E_DATABASE_URL` and no `DOTENV_PRIVATE_KEY_E2E`, so it cannot decrypt `.env.e2e`. A name that is not in `package.json` fails the job before the installs and before any branch is created.

Creating the branch retries up to four times with exponential back-off (2s, 4s, 8s), treats a lost response (no HTTP status) as retryable, and stops immediately on 401, 403, 409, and 422. The name is the same on every attempt, so a lost response can never produce a second untracked branch; the cost is that when every response is lost, or a retry after a lost response gets a 409, no branch id was ever recorded, so the run fails and the delete step has nothing to delete. The branch is created with `expires_at` set `branch-expiry-hours` ahead, so Neon deletes that branch (`ci-<run id>-<run attempt>`) by itself and the warning says when. The branch id is recorded as soon as Neon returns it, so cleanup finds the branch even when the connection string is missing. Deleting retries the same way, treats 404 as already gone, and reports a failure it cannot recover from as a warning naming the branch, never as a failure of the run. A run cancelled while the create request is in flight has the same gap; `expires_at` still removes that branch, but the cancelled step cannot print a warning saying so. When the create step itself ends without a recorded id after a lost response, a 5xx, a 409, or a response with no branch id, it prints a warning naming the branch. The tests have a 20 minute budget on their own step, with a 30 minute job timeout only as a backstop: a job-level timeout kills the job before the delete step can run.

The Playwright report is uploaded as `playwright-report-<run attempt>` (7 days) when the test step fails or is cancelled, and not when an earlier step failed. Inside the artifact the report sits under the folder it was written to (`playwright-report/` or `e2e/report/`); if neither folder exists, the step logs a warning and uploads nothing.

Call it once per workflow run: the branch and artifact names come from the run id and attempt, so a second call in the same run (a matrix, for example) would collide.

Three things stay in the calling workflow:

- The `if:` that decides whether e2e runs (a changed-paths filter, same-repository pull requests only). Which events and paths matter is a property of the project, and a reusable workflow cannot see the caller's other jobs.
- A job-level `concurrency` group on the calling job when the Neon plan caps branches, with `cancel-in-progress: false`, so a queued run waits for a free branch instead of cancelling a run that is mid-test. GitHub keeps only one waiting run per group, so a third arrival replaces the one already waiting, which then reports as cancelled and has to be re-run.
- The gate job that turns `skipped` into a pass. It keeps its own name, so a required status check does not have to be renamed when the job moves into this workflow.

```yaml
jobs:
  e2e:
    if: github.event.pull_request.head.repo.full_name == github.repository
    uses: neonpixels-studio/packages/.github/workflows/e2e-neon.yml@<full-40-character-commit-sha> # main
    permissions:
      contents: read
    concurrency:
      group: e2e-neon
      cancel-in-progress: false
    with:
      node-version-file: .nvmrc
      parent-branch: e2e # optional
    secrets:
      DOTENV_PRIVATE_KEY_E2E: ${{ secrets.DOTENV_PRIVATE_KEY_E2E }}

  e2e-gate:
    name: E2E Gate
    needs: [e2e]
    if: always()
    runs-on: ubuntu-latest
    steps:
      - run: '[ "${E2E_RESULT}" = success ] || [ "${E2E_RESULT}" = skipped ]'
        env:
          E2E_RESULT: ${{ needs.e2e.result }}
```

Pass the secret by name, never with `secrets: inherit`. Runs from forks on `pull_request`, and Dependabot runs without a matching Dependabot secret, receive no secrets, so those runs fail at the create step with an error naming the empty key; skip the job for those actors, or add the key to the Dependabot secret store too. Do not call this workflow from `pull_request_target` or `workflow_run` with the PR head checked out, since those runs receive the key alongside untrusted code. The tests see everything `.env.e2e` decrypts to, so use a key whose values are safe for the code under test.

## Preview builds

[pkg.pr.new](https://pkg.pr.new) publishes preview builds (never to npm) of approved pull requests and of `main`, through `.github/workflows/preview-release.yml`. It needs the [pkg.pr.new GitHub App](https://github.com/apps/pkg-pr-new) installed on this repository, and "Require approval for all external contributors" enabled under Settings > Actions > General. See `CONTRIBUTING.md`.

## Releasing

Changesets versions each package on its own (only packages named in a changeset are released, plus any dependent whose range no longer covers the new version) and publishes them through npm trusted publishing, with no stored npm token. `.github/workflows/release.yml` opens a "Version Packages" pull request from pending changesets; the maintainer merging it publishes. CI fails a pull request that changes a published package without a changeset, and a `release-dry-run` job packs every package and runs `npm publish --dry-run`. See `CONTRIBUTING.md`.

## Versioning

From 1.0.0 on, every package follows [semantic versioning](https://semver.org): a breaking change ships only in a new major version, new features in a minor, and fixes in a patch. The public surface is:

- everything a package's README documents: its `exports` entries, options and their defaults, response shapes, and the environment variables it reads
- for the Nuxt layers, also the documented auto-imports, components, routes, and `runtimeConfig` keys
- each package's supported peer dependency and Node.js ranges
- the names of the bins (`np-*` in `@neon-pixels/scripts`), their flags, and the environment variables they read
- the inputs, outputs, secrets, and required caller permissions of the reusable workflows under `.github/workflows/`
- the synced template paths and the `np-sync` section names in `@neon-pixels/scripts`

Anything not documented in a package's README or here is not public and can change in any release.

## License

MIT, see `LICENSE`.
