# @neon-pixels/netlify-functions

## 1.1.1

### Patch Changes

- f2c9894: Update development dependencies; no change to the published API or peer ranges.

## 1.1.0

### Minor Changes

- e3ff4f9: Cron monitor options accept `failureIssueThreshold`, `recoveryThreshold`, and `timezone`. Values you set are sent with the check-ins and overwrite what was set by hand in Sentry.

## 1.0.1

### Patch Changes

- 3526356: Update development dependencies; no change to the published API or peer ranges.

## 1.0.0

### Major Changes

- 9422ae8: First stable release. From 1.0.0 on, this package follows semantic versioning: a breaking change ships only in a new major version. This entry adds no code change of its own. Move your range to `^1.0.0`, and set every `scripts-version` workflow input to `1.0.0` once it is on npm.

## 0.14.0

### Minor Changes

- a3edb6c: `initFunctionSentry` and `scheduledFunction` accept a `release`, so Sentry events from functions carry one and an issue resolved in the next release reopens when the error continues after the deploy.
- 465efd5: `scheduledFunction` takes an `env` option: `false` skips env loading, `{ file }` chooses the dotenvx file per deploy context, and `{ load }` supplies your own loader. `@dotenvx/dotenvx` is now an optional peer, imported only when it is used, and a missing install fails with an error naming it. Breaking: `loadFunctionEnv` now returns a promise, so `await` it if you call it yourself.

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

### Minor Changes

- 079bc4d: `initFunctionSentry` and `scheduledFunction` now accept and forward `beforeSendSpan` and `traceLifecycle`, so a scrubber can see the spans Sentry 11 streams by default. The missing-scrubber warning names `beforeSendSpan` for the `"stream"` lifecycle and `beforeSendTransaction` for `"static"`.

  Configs that pass `beforeSend` and `beforeSendTransaction` with tracing on but no `beforeSendSpan` now log the warning under the default lifecycle; add `beforeSendSpan` (for example `scrubSpan` from `@neon-pixels/sentry`).

## 0.9.0

### Patch Changes

- d038721: Update development dependencies to their latest minor and patch releases, and let the `db` package's optional `@electric-sql/pglite` peer range accept 0.6 alongside 0.5. Other peer dependency ranges are unchanged.

## 0.8.0

### Minor Changes

- c2167b6: `initFunctionSentry` and `scheduledFunction` accept `beforeSendTransaction` and `maxValueLength`, and `initFunctionSentry` logs an error when tracing is on with `beforeSend` but no `beforeSendTransaction`.

## 0.7.0

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.0

### Patch Changes

- f219886: Peer ranges now accept `@dotenvx/dotenvx` 2 and `@sentry/node` 11 (the 1.x and 10.x ranges are dropped, since the tests now run against 2 and 11). Add `@sentry/node` at the same version as your other Sentry SDK so one copy is installed.

## 0.4.0

No changes in this release.

## 0.3.0

### Minor Changes

- e21c8b6: Add @neon-pixels/netlify-functions: helpers for scheduled Netlify functions covering deploy context, dotenvx env loading, Sentry start and flush, cron monitor check-ins, and bounded batch runs.
