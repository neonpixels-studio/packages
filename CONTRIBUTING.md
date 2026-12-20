# Contributing

Setup, commands, and hooks are in `README.md`. This file covers how changes reach npm.

## Releasing

Every package is published publicly as `@neon-pixels/*` and versioned on its own: a release bumps the packages a changeset names, so version numbers drift apart (`consent` 1.4.0 next to `scripts` 1.1.2 is expected). A dependent is released only when its dependency's new version falls outside the dependent's range.

While a package is below 1.0, use `patch` for fixes and `minor` for everything else, breaking changes included; the only `major` below 1.0 is the maintainer's graduation to 1.0.0. From 1.0.0 on, use `patch` for fixes, `minor` for new features, and `major` for anything that breaks an app: a removed or renamed export, option, bin flag, env name, workflow input, or template section; a narrower peer range; a changed default or response shape. A major needs the maintainer's `semver-major` label on the pull request, and every workspace package that lists the major-bumped package in `dependencies`, `peerDependencies`, or `optionalDependencies` must be named in a changeset in the same pull request (you choose its bump). Changesets releases a dependent only when the new version falls outside its range, and then always as a `patch`, never a `major`, even for a peer dependency, so a breaking change would otherwise reach apps through a patch update of the dependent.

1. **Add a changeset.** If your pull request changes a published package, run `pnpm changeset`, select the packages you changed, and write a one-line summary for the package's users. Commit the file in `.changeset/`. CI fails a pull request that changes a package's source without a changeset naming that package. Changes to tests, docs (`*.md`), CI, or tooling need none.
2. **Merge to `main`.** The release workflow (`.github/workflows/release.yml`) sees the pending changesets and opens or updates one pull request titled "Version Packages". It holds the version bump and changelog entries for everything pending. CI runs on it automatically (the workflow dispatches `ci.yml` on the `changeset-release/main` branch, because pull requests opened with `GITHUB_TOKEN` do not trigger CI themselves).
3. **The maintainer merges "Version Packages".** Only the maintainer merges this pull request. Merging it is the release: the workflow lints, type checks, tests, and builds, packs each package, checks every tarball (built output present, no tests, source maps, secrets, files outside the package's `files` list, or leftover `workspace:` ranges), then publishes to npm, pushes git tags, and creates GitHub releases.

Publishing uses npm trusted publishing (OIDC). There is no npm token anywhere in this repository, and the publish step must stay in `release.yml` itself, because npm matches the trusted publisher on the calling workflow's filename.

If a package name does not exist on npm yet, the publish step fails naming it and pointing here. Every other package still publishes, except any that depend on the missing one (they are held back so nobody installs a broken dependency). Complete "Adding a new package" for that name, then re-run the failed workflow.

Never run `npm publish`, `pnpm publish`, `changeset version`, or `changeset publish` by hand, and never create tags yourself.

### One-time repository setup

- Settings > Actions > General: enable "Allow GitHub Actions to create and approve pull requests", or the "Version Packages" pull request cannot be opened.

## Package anatomy

Every package follows this shape. A reviewer should be able to check a new package against this list.

- **Location and name:** directory `packages/<name>`, published as `@neon-pixels/<name>`.
- **ESM only:** `"type": "module"`. No CommonJS build.
- **Explicit `exports` map:** list every public entry point, and nothing else is importable. Include `"./package.json"`. No `main` fallback needed.
- **`files` list:** an allowlist of what ships. CI checks the packed tarball against it.
- **`publishConfig.access`:** `"public"`.
- **`repository`:** `url` of `git+https://github.com/neonpixels-studio/packages.git` and `directory` of `packages/<name>`. The URL must match this repository exactly or npm rejects the publish.
- **`license`:** `MIT`, with a copy of `LICENSE` in the package directory.
- **`engines`:** the same `node` range as the root `package.json`.
- **`version`:** its own. A new package starts at `0.0.0` (see "Adding a new package"); Changesets bumps it from there.
- **`README.md`:** what it is, install command, and usage for each entry point.
- **Tests beside the code:** `packages/<name>/tests/**/*.test.ts` (or `src/**/*.test.ts`), run by the root `pnpm test:ci`. Tests must fail when the behavior they cover breaks.

### How packages are built

- **TypeScript packages** compile to `dist` with type declarations (`.d.ts`) using [tsdown](https://tsdown.dev) for the whole repo. One tool means one config shape and one thing to upgrade. tsdown emits ESM plus declarations with no per-package plumbing, and it is the maintained successor to tsup. The package's `build` script runs it, `exports` points at `dist`, and `files` lists `dist`. Never ship `src`, tests, or source maps (the tarball check rejects them). Add tsdown as a root dev dependency when the first TypeScript package lands.
- **Config-only packages** (such as `prettier-config`) ship their source as plain ESM JavaScript and have no `build` script. Add a `typecheck` script if the package has JSDoc types or TypeScript tests.

The root `pnpm build` and `pnpm typecheck` run each package's script where one exists.

### Dependency policy

The tool a preset configures (Prettier, ESLint, Vitest, Playwright, Nuxt) is a `peerDependency`, never a `dependency`, so the app controls the version and ends up with one copy. Also list it as a `devDependency` so the package's own tests can run. If a peer is only needed by one entry point, mark it optional in `peerDependenciesMeta`. Plugins the preset loads (such as `prettier-plugin-tailwindcss`) follow the same rule.

Sibling `@neon-pixels/*` packages are depended on with `workspace:^`, never `workspace:*`: pnpm publishes `workspace:*` as an exact version, so because packages version independently every sibling release would leave the dependent's range, force a dependent release, and could leave an app with two copies of one layer. `workspace:^` publishes a caret range, so a dependent accepts any later minor or patch of a 1.x sibling. Below 1.0 a caret range covers only one minor version, so a sibling's minor release also releases its dependents.

### The package rule

A package holds only what at least two apps share. Never add an option, export, or branch that exists for one app. If one app differs, it overrides in its own config.

### Entry point names

Presets that differ per stack expose one entry point per stack, named for the stack: `nuxt`, `vitepress`, `node`. The default entry point (`.`) is the base with no stack assumptions. A single concern that adds a plugin or tool uses that tool's name, as `prettier-config` does with `/tailwind`.

### Changesets

Follow "Releasing" above: `patch` for fixes, `minor` for new features, `major` for breaking changes (it needs the `semver-major` label and named dependents). A package still below 1.0 follows the below-1.0 rule in "Releasing". Write the summary for the package's users.

## Adding a new package

1. Create `packages/<name>` following "Package anatomy" above.
2. Add a changeset naming the new package. A new package starts at `0.0.0`, so its first changeset is `minor` and it starts below 1.0. While it is below 1.0, follow the below-1.0 rule in "Releasing"; the maintainer graduates it to 1.0.0 with a `major` changeset.
3. Run `pnpm install` to link it into the workspace and update `pnpm-lock.yaml`, then `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, and `pnpm build`.
4. Open the pull request. CI packs the package and checks the tarball in the `release-dry-run` job.
5. **Reserve the name on npm** (maintainer only, one time): publish a placeholder under the `@neon-pixels` scope so the name exists. A trusted publisher can only be attached to a package that exists. This is the one manual step: the maintainer publishes the first version of a new name by hand.
6. **Attach the trusted publisher** on npmjs.com: the package's Settings > Trusted publisher > GitHub Actions, organization `neonpixels-studio`, repository `packages`, workflow filename `release.yml`. npm does not validate this when you save it, so a typo only shows up at publish time.
7. Merge the changeset. The next "Version Packages" release publishes the package with provenance.

Steps 5 and 6 must be done before the release can publish the new name.

## Trying an unreleased package in an app

Pack it and install the tarball in the app:

```sh
pnpm --filter @neon-pixels/<name> exec pnpm pack --pack-destination /tmp/neon-pixels-packs
cd ../my-app
pnpm add -D /tmp/neon-pixels-packs/neon-pixels-<name>-<version>.tgz
```

The tarball is what npm would serve, so it catches a wrong `files` list or `exports` map that a workspace link hides. Re-pack and re-install after each change. Do not commit the tarball path to the app.

### Trying an unreleased package from a pull request or `main`

Pack-and-install above works offline. The other route is a preview build published by [pkg.pr.new](https://pkg.pr.new) (`.github/workflows/preview-release.yml`). Nothing goes to npm.

A preview is published when a reviewer with write access approves a pull request's latest commit (approving an older commit publishes nothing), and on every push to `main`. A pull request that is not approved yet has no preview. The workflow comments an install link on the pull request and updates that one comment on later runs.

The link takes one of three forms. `<name>` is the package directory name, as in `packages/<name>`:

```sh
# By pull request number (follows the latest approved commit)
pnpm add -D https://pkg.pr.new/@neon-pixels/<name>@<pull-request-number>
# By commit (pinned)
pnpm add -D https://pkg.pr.new/@neon-pixels/<name>@<short-sha>
# Latest main
pnpm add -D https://pkg.pr.new/@neon-pixels/<name>@main
```

The short form above (`https://pkg.pr.new/@neon-pixels/<name>@...`) only works once the package exists on npm, because pkg.pr.new reads the package's npm metadata to shorten the URL. Before that, use the long form the pull request comment shows, which includes `neonpixels-studio/packages`.

A preview link may sit in an app's draft pull request while you test. Replace it with a released version before that pull request merges. A preview URL is not a version: it can disappear, and the app's lockfile would keep pointing at it.

## Previewing the `nuxt-ui` components

`packages/nuxt-ui/playground` is a small Nuxt app that extends the layer and shows every component and variant on one page, with switches for the theme and the accent. It is not published: the package's `files` list leaves it out, and it is not a workspace package. Use it to see a component change in a real browser before writing the test for it.

```sh
pnpm playground:nuxt-ui        # dev server with hot reload
pnpm playground:nuxt-ui:build  # production build, as Netlify runs it
```

Both build the layer's workspace dependencies first, because the layer reads `@neon-pixels/consent` from its built output. The consent banner and the cookie settings link render only when a consent service is configured, so set `NUXT_PUBLIC_GA_MEASUREMENT_ID` or `SENTRY_DSN` in the shell to see them. The test fixture in `packages/nuxt-ui/tests/fixtures/app` is separate on purpose: the browser tests depend on its exact markup.

### Deploying the playground to Netlify

`packages/nuxt-ui/playground/netlify.toml` holds the build settings. To create the site, import this repository in Netlify, leave the base directory empty (the repository root), and set the package directory to `packages/nuxt-ui/playground`. Netlify then installs the workspace at the root with the pnpm version in `packageManager`, uses the Node version in `.nvmrc`, and runs the build command from the root. The site needs no environment variables. Every page is server-rendered by a Netlify function, because `@neon-pixels/nuxt-base` sends a per-request nonce in its Content-Security-Policy.

Production deploys of the site cost Netlify credits, so production only builds when the playground can look different. Deploy previews of pull requests are free and always build. For a production build, the `ignore` command (`scripts/playground/ignore-build.ts`) compares the commit with the last one Netlify built and cancels the build unless something changed in `packages/nuxt-ui` or in a workspace package it depends on, directly or through another one. A release that bumps only other packages, or a dependency bump elsewhere in the repo, leaves the site alone. Without a previous build to compare, on a retry of the same commit, or when git cannot diff the two, it builds.
