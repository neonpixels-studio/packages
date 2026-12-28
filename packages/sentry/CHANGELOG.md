# @neon-pixels/sentry

## 1.0.2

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

No changes in this release.

## 0.9.0

### Patch Changes

- d038721: Update development dependencies to their latest minor and patch releases, and let the `db` package's optional `@electric-sql/pglite` peer range accept 0.6 alongside 0.5. Other peer dependency ranges are unchanged.

## 0.8.0

### Minor Changes

- 0751204: `dropExpectedClientErrors` takes an optional third argument with an `isExpected(error)` predicate, so an app can keep upstream failures that carry a 4xx `statusCode`. The nuxt-base server `beforeSend` now passes h3's `isError`, so a non-h3 error with a `statusCode` is kept. This changes what the server reports: a non-h3 error with a 4xx `statusCode` (an ofetch `FetchError`, a custom error class) is now sent to Sentry instead of dropped.

## 0.7.0

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.0

### Minor Changes

- 4341fd1: Add @neon-pixels/sentry: one event, span, and Replay scrubber that redacts credentials and URL query strings, an expected-client-error filter, ignore and deny URL lists, and Netlify-aware environment naming.
