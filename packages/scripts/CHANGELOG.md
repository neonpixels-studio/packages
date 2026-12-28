# @neon-pixels/scripts

## 1.2.1

### Patch Changes

- 68f4411: `np-audit-gate` now limits each audit attempt to 90 seconds and retries a registry error, a timeout, or an unusable report twice before failing. A missing package manager or oversized output fails at once.

## 1.2.0

### Minor Changes

- 8826f1a: `np-audit-gate` now warns, and adds a step summary line, for each allowlist entry that expires within 14 days. The warning does not change the exit code.
- 77f7b63: `np-should-deploy` deploys a commit that is already live when `FORCE_DEPLOY` is `true`, for a scheduled rebuild.

## 1.1.0

### Minor Changes

- ecbb4f9: `np-sync-templates --stack nuxt` now writes a Dependabot config that groups `vitest` with `@vitest/*` and `pinia` with `@pinia/nuxt` (with security-update twins), so coupled peer bumps arrive in one pull request.

  A Nuxt repository that already defines a group named `vitest` or `pinia` (or one that claims those packages) in its `repo-groups` section must remove it before syncing: a second group with the same name is invalid YAML.

## 1.0.0

### Major Changes

- 9422ae8: First stable release. From 1.0.0 on, this package follows semantic versioning: a breaking change ships only in a new major version. This entry adds no code change of its own. Move your range to `^1.0.0`, and set every `scripts-version` workflow input to `1.0.0` once it is on npm.

## 0.14.0

### Minor Changes

- a589d90: The synced `.husky/pre-push` hook now runs `lint:ci` on every stack (falling back to `lint` when the repository has no `lint:ci` script or `origin/$BASE_BRANCH` is missing), honors `BASE_BRANCH` (default `main`), and the nuxt hook runs `nuxt prepare` with `NODE_ENV=development`. Run `np-sync-templates` after updating to pick up the new hook.

## 0.13.0

### Minor Changes

- 18b615e: Narrow the synced `.gitleaks.toml` allowlist. This is breaking for consumers: sample and example files (`.env.sample`, `.env.example`, `*.example`) are now scanned, and only placeholder-looking values are exempt there, and fixture directories are exempt only under a test root (`test/`, `tests/`, `__tests__/`, `e2e/`, `spec/`, `.vitepress/tests/`). After updating, run `np-sync-templates`, run the gitleaks scan, and add a `repo-allowlists` entry (with `targetRules`, an exact path, and a regex for the value) for each synthetic value it now reports. The `postgres-connection-string-with-credentials` rule now reports only the password as the secret, so a `regexes` entry for that rule must match the password, not the URL, unless it sets `regexTarget = "match"`.

### Patch Changes

- 2dccbb0: The synced Dependabot templates now group every `neonpixels-studio/packages` reusable-workflow update into one pull request, so the workflow SHAs stay on a single commit.

## 0.12.0

### Patch Changes

- 6b0daa7: The synced `post-checkout` hook no longer runs `npm install` during a rebase or bisect, and no longer fails the checkout when `npm install` fails; both hooks print a warning to run it by hand.
- f90bf67: The synced pre-commit hook now shows the file, line, and rule of a blocked secret, and the README and the "not installed" warning state that gitleaks 8.25.0 or newer is needed for `[[allowlists]]`.

## 0.11.0

No changes in this release.

## 0.10.0

### Minor Changes

- 8f9086e: The reusable `lighthouse.yml` now runs the caller's own installed `@lhci/cli` (a pinned version when the caller has none) instead of the bundled Lighthouse CI action, so audit scores match the caller's own `lhci autorun`.
- ccb19f8: Add `np-check-scripts-version`, which fails when a `scripts-version` input in `.github/workflows` differs from the installed `@neon-pixels/scripts` version, and reports expression values as not checkable.
- 7000cca: Add a `--from <idx>` option to `np-check-migration-snapshots` so repositories whose early migrations have no snapshots can check from a given migration onward.

### Patch Changes

- a766408: Anchor the synced gitleaks `clerk-secret-key` rule at a word boundary so identifiers that merely contain `sk_live_` or `sk_test_` (such as `task_test_...`) no longer block commits.

## 0.9.0

### Minor Changes

- 08026f7: `np-sync-templates` keeps a repository's own npm Dependabot groups and `ignore` entries placed inside the new `repo-groups` and `repo-ignores` sections of `.github/dependabot.yml`; entries outside them are still overwritten, so run `--check` and move existing ones into the sections before syncing (`github-actions` groups and ignores are still overwritten). The `vitepress` template now groups `@vitest/*` with `vitest`.
- c6a2720: `np-sync-templates` adds a `.husky/post-checkout` hook that runs `npm install` when a branch switch changes `package.json` or `package-lock.json`. `post-merge` only fires on merges and merge-style pulls, so checking out a branch with new dependencies left `node_modules` stale. Run `np-sync-templates` after upgrading: until you do, `np-sync-templates --check` reports the new file as missing.
- 15095ef: `np-sync-templates` now writes `.gitleaks.toml` with `[[allowlists]]` instead of the deprecated `[allowlist]` table, and the `allowlist` section is replaced by `repo-allowlists`, which holds whole `[[allowlists]]` entries so an entry can be limited to one rule and one path. If your `.gitleaks.toml` has lines in the old `allowlist` section, the sync stops and tells you to move them into a `[[allowlists]]` entry in `repo-allowlists` (see the README); an empty old section is replaced automatically.

### Patch Changes

- 800c1ab: `np-audit-gate` no longer tells you to remove a stale allowlist entry in a production-only run, where an entry for a dev-only advisory always looks stale. The warning and step summary now say the entry matched nothing in production dependencies and an `--include-dev` run may still need it. An `--include-dev` run still reports stale entries as safe to remove.

## 0.8.0

No changes in this release.

## 0.7.0

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.0

### Minor Changes

- 2b259ab: `np-audit-gate --include-dev` audits all dependencies, not just production ones, and the printed result and step summary name the audited scope.
- 5a279b9: The synced Dependabot template groups every `@neon-pixels/*` update into its own pull request, listed ahead of `minor-and-patch` in the base and vitepress variants.
- 5ae85ef: `np-should-deploy` now always deploys on a manual run (`workflow_dispatch`), without calling Netlify, so a rebuild after a Netlify environment change is no longer skipped. Callers must bump `scripts-version` to pick this up.

### Patch Changes

- 207bf8c: `np-sync-templates` raises the Node 22 floor in the synced `engines.node` range from 22.17.0 to 22.18.0, the first release that runs `.ts` files without a flag.

## 0.3.0

### Minor Changes

- 3971d92: Add the np-check-absent-dependency bin, which fails when a package appears in a build output directory, and a buildTimeOnly allowlist field that np-audit-gate accepts and the bin can read.
- d0e8e65: Add np-check-migration-drift, np-check-migration-snapshots, and np-report-lighthouse-failure bins for drizzle migration bookkeeping checks and Lighthouse failure issues.
- a27ffde: Add the np-sync-templates bin, which copies husky hooks, Dependabot config, the base gitleaks config, .nvmrc, and a matching engines.node range into a repository and fails with --check on drift.

### Patch Changes

- 23a4971: np-should-deploy now compares against the site's published deploy, so a manual rollback or locked auto-publishing no longer makes it skip a needed deploy.
- 9e39f7c: np-verify-netlify-deploy now accepts a site UUID, site name, or domain in NETLIFY_SITE_ID when verifying a known deploy id, the same as when searching by trigger title.

## 0.2.0

### Minor Changes

- 031fb1c: Add the `np-should-deploy` and `np-verify-netlify-deploy` bins for scheduled Netlify production deploys: skip when the live deploy is already the latest commit, then verify the triggered deploy finished on the expected commit.
- 194b303: Add `@neon-pixels/scripts` with the `np-audit-gate` dependency audit gate (npm and pnpm, reviewed allowlist with expiry dates) and the `np-check-action-pinning` check for SHA-pinned GitHub Actions.
