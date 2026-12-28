# @neon-pixels/nuxt-base

## 1.1.2

### Patch Changes

- f2c9894: Update development dependencies; no change to the published API or peer ranges.
- Updated dependencies [f2c9894]
  - @neon-pixels/sentry@1.0.2

## 1.1.1

### Patch Changes

- 3526356: Update development dependencies; no change to the published API or peer ranges.
- Updated dependencies [628e9f6]
- Updated dependencies [a35d8d1]
- Updated dependencies [3526356]
  - @neon-pixels/security@1.1.0
  - @neon-pixels/sentry@1.0.1

## 1.1.0

### Minor Changes

- dec1227: Add `runtimeConfig.csp.reportOnly` (set from `NUXT_CSP_REPORT_ONLY`, default `false`), which sends the layer's nonce policy as `Content-Security-Policy-Report-Only` instead of the enforced header, so an app can watch reports before it enforces.

## 1.0.0

### Major Changes

- 9422ae8: First stable release. From 1.0.0 on, this package follows semantic versioning: a breaking change ships only in a new major version. This entry adds no code change of its own. Move your range to `^1.0.0`, and set every `scripts-version` workflow input to `1.0.0` once it is on npm.

### Patch Changes

- Updated dependencies [9422ae8]
  - @neon-pixels/security@1.0.0
  - @neon-pixels/sentry@1.0.0

## 0.14.0

### Patch Changes

- 597995f: Update development dependencies. Nothing changes for users: no runtime dependency or peer range changed.
- Updated dependencies [a387b22]
- Updated dependencies [597995f]
  - @neon-pixels/security@0.14.0
  - @neon-pixels/sentry@0.14.0

## 0.13.0

### Minor Changes

- a011deb: Breaking: the `./build` entry now exports only the documented helpers (now including `buildCspHeaders`). These internal values `assertNoUnsafeScriptSources`, `RETIRED_ENVIRONMENT_NAMES`, `SCRUB_PATTERNS_ENVIRONMENT_NAME`, `SCRUB_PATTERNS_KEY`, `parseScrubPatterns`, and `serializeScrubPatterns` are no longer exported. No documented export changed.

### Patch Changes

- 0d7a7f5: Sibling `@neon-pixels` packages are now depended on with a caret range instead of an exact version, so an app can share one copy of each layer when its `@neon-pixels` packages are on the same minor version (before 1.0).
- Updated dependencies [3cc5b08]
  - @neon-pixels/security@0.13.0
  - @neon-pixels/sentry@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [ef1d818]
  - @neon-pixels/security@0.12.0
  - @neon-pixels/sentry@0.12.0

## 0.11.0

### Minor Changes

- 02bbeb6: Session Replay now records only while the page URL has no query string or fragment, so one-time codes in OAuth callbacks and signed URLs never reach a replay; leaving such a URL starts a new replay.

### Patch Changes

- 7e350ed: Update development dependencies (fallow 3.52, nuxt 4.7.1, vitest 5.1) and adapt tests to them.
- Updated dependencies [7e350ed]
  - @neon-pixels/sentry@0.11.0
  - @neon-pixels/security@0.11.0

## 0.10.0

### Minor Changes

- 3b2764a: Add a `./testing` entry that re-exports the server `useSiteUrl` util and the `cspNonce` Nitro plugin, so an app's unit tests can import them by package name.

### Patch Changes

- a5b021a: The `./build` entry can now be imported from server code: no module under `shared/lib` spells out the `process.env.SENTRY_*` text that `nitro.replace` rewrites.
- Updated dependencies [17522ca]
- Updated dependencies [40ad252]
  - @neon-pixels/security@0.10.0
  - @neon-pixels/sentry@0.10.0

## 0.9.0

### Patch Changes

- d038721: Update development dependencies to their latest minor and patch releases, and let the `db` package's optional `@electric-sql/pglite` peer range accept 0.6 alongside 0.5. Other peer dependency ranges are unchanged.
- Updated dependencies [d038721]
  - @neon-pixels/sentry@0.9.0
  - @neon-pixels/security@0.9.0

## 0.8.0

### Minor Changes

- 96fa3df: Add `runtimeConfig.public.sentry.scrubPatterns` for an app's own Sentry scrub patterns, applied on the client, the server, and in Session Replay, and drop deliberate h3 errors with a 300 to 499 status on the server. `h3` is now a peer dependency.
- 0751204: `dropExpectedClientErrors` takes an optional third argument with an `isExpected(error)` predicate, so an app can keep upstream failures that carry a 4xx `statusCode`. The nuxt-base server `beforeSend` now passes h3's `isError`, so a non-h3 error with a `statusCode` is kept. This changes what the server reports: a non-h3 error with a 4xx `statusCode` (an ofetch `FetchError`, a custom error class) is now sent to Sentry instead of dropped.

### Patch Changes

- Updated dependencies [0751204]
  - @neon-pixels/sentry@0.8.0
  - @neon-pixels/security@0.8.0

## 0.7.0

### Patch Changes

- @neon-pixels/security@0.7.0
  - @neon-pixels/sentry@0.7.0

## 0.6.0

### Patch Changes

- @neon-pixels/security@0.6.0
  - @neon-pixels/sentry@0.6.0

## 0.5.0

### Minor Changes

- ee757e6: Add `@neon-pixels/nuxt-base`, a Nuxt layer with the shared Nuxt config, a validated `useSiteUrl()`, typed runtime config, retired-variable checks, and the Sentry start-up files.
- f5865f9: Send an enforced nonce-based Content-Security-Policy and the static security headers from the layer, extended through `runtimeConfig.csp.directives` and `runtimeConfig.csp.reportEndpoint`.

### Patch Changes

- Updated dependencies [c573044]
- Updated dependencies [6428a25]
  - @neon-pixels/security@0.5.0
  - @neon-pixels/sentry@0.5.0
