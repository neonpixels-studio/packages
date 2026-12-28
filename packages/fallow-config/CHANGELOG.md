# @neon-pixels/fallow-config

## 1.1.0

### Minor Changes

- 6d36ee3: Support fallow 4: extend `npm:@neon-pixels/fallow-config/fallow-4.json` on fallow 4. Fallow 3 keeps using `npm:@neon-pixels/fallow-config`, which is unchanged.

### Patch Changes

- f2c9894: Update development dependencies; no change to the published API or peer ranges.

## 1.0.1

### Patch Changes

- 3526356: Update development dependencies; no change to the published API or peer ranges.

## 1.0.0

### Major Changes

- 9422ae8: First stable release. From 1.0.0 on, this package follows semantic versioning: a breaking change ships only in a new major version. This entry adds no code change of its own. Move your range to `^1.0.0`, and set every `scripts-version` workflow input to `1.0.0` once it is on npm.

## 0.14.0

### Patch Changes

- 597995f: Update development dependencies. Nothing changes for users: no runtime dependency or peer range changed.

## 0.13.0

No changes in this release.

## 0.12.0

No changes in this release.

## 0.11.0

### Patch Changes

- 7e350ed: Update development dependencies (fallow 3.52, nuxt 4.7.1, vitest 5.1) and adapt tests to them.

## 0.10.0

### Patch Changes

- ca70fe1: Treat `@neon-pixels/scripts` as used: it is run only from GitHub workflows, so fallow no longer reports it as an unused devDependency or removes it with `fallow fix`.

## 0.9.0

### Patch Changes

- d038721: Update development dependencies to their latest minor and patch releases, and let the `db` package's optional `@electric-sql/pglite` peer range accept 0.6 alongside 0.5. Other peer dependency ranges are unchanged.

## 0.8.0

### Patch Changes

- 8f1e406: Treat `@neon-pixels/fallow-config`, `@neon-pixels/prettier-config`, and `@neon-pixels/tsconfig` as used, so `fallow fix` no longer deletes packages that are referenced only from config files. If your `.fallowrc.json` sets its own `ignoreDependencies`, add these three packages to that list, because arrays replace the base's.

## 0.7.0

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.0

No changes in this release.

## 0.2.0

### Minor Changes

- 7be5022: Add a shared fallow base config that sets the duplicate and complexity thresholds once. Extend it with `"extends": "npm:@neon-pixels/fallow-config"`.
