# @neon-pixels/consent

## 1.0.0

### Major Changes

- 9422ae8: First stable release. From 1.0.0 on, this package follows semantic versioning: a breaking change ships only in a new major version. This entry adds no code change of its own. Move your range to `^1.0.0`, and set every `scripts-version` workflow input to `1.0.0` once it is on npm.

## 0.14.0

No changes in this release.

## 0.13.0

No changes in this release.

## 0.12.0

No changes in this release.

## 0.11.0

No changes in this release.

## 0.10.0

### Minor Changes

- c231a62: Export `disableGoogleAnalytics(window, measurementId)`, which turns Google Analytics off for a measurement id by setting the `ga-disable-<id>` flag without writing to storage or cookies. `deny()` uses it internally and behaves as before.

### Patch Changes

- acf569e: Stop a legacy consent value from outliving a write that storage refused: `createBrowserStorage` now reports whether a write was saved, migrating a legacy value behaves as it does for storage that throws, and `grant()` and `deny()` remove the current and legacy keys before writing.

## 0.9.0

### Minor Changes

- deb64b0: Adds `trackGoogleAnalyticsEvent(window, eventName, params?)`, which queues a gtag `event` command in the shape gtag.js requires. It does nothing until `loadGoogleAnalytics` has configured the window and after `deny()`, and never throws, so apps no longer need their own gtag queue code.

## 0.8.0

### Minor Changes

- 9319d71: `@neon-pixels/consent` now exports `createBrowserStorage(resolveStorage)`, a storage wrapper that never throws when the browser blocks storage. `@neon-pixels/nuxt-ui` uses it and no longer exports (breaking) `createResilientStorage`.
- fe1c913: `@neon-pixels/consent` now exposes `hadGrant` (true after any earlier grant, including an expired one or one hidden by a privacy signal) and `clearCookies()` (expires `_ga` cookies without recording a denial). `@neon-pixels/nuxt-ui` uses them to clear `_ga` cookies on mount for an expired grant or a grant hidden by a privacy signal, without storing a denial (a signal visitor's stored grant is no longer overwritten with a denial).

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

- 8497b77: Add @neon-pixels/consent: a 180-day analytics consent record, privacy-signal detection, and a Google Analytics loader that takes every browser object as an argument.
