# @neon-pixels/playwright-preset

## 1.0.2

### Patch Changes

- f2c9894: Update development dependencies; no change to the published API or peer ranges.

## 1.0.1

### Patch Changes

- 3526356: Update development dependencies; no change to the published API or peer ranges.

## 1.0.0

### Major Changes

- 9422ae8: First stable release. From 1.0.0 on, this package follows semantic versioning: a breaking change ships only in a new major version. This entry adds no code change of its own. Move your range to `^1.0.0`, and set every `scripts-version` workflow input to `1.0.0` once it is on npm.

### Patch Changes

- Updated dependencies [9422ae8]
  - @neon-pixels/consent@1.0.0

## 0.14.0

### Patch Changes

- 597995f: Update development dependencies. Nothing changes for users: no runtime dependency or peer range changed.
- @neon-pixels/consent@0.14.0

## 0.13.0

### Patch Changes

- @neon-pixels/consent@0.13.0

## 0.12.0

### Patch Changes

- @neon-pixels/consent@0.12.0

## 0.11.0

### Patch Changes

- 7e350ed: Update development dependencies (fallow 3.52, nuxt 4.7.1, vitest 5.1) and adapt tests to them.
- @neon-pixels/consent@0.11.0

## 0.10.0

### Patch Changes

- edb9ef5: `authenticate` now waits, up to 15 seconds, for the page to stay on `protectedPath` and for `window.Clerk.user` to be set before saving the browser state, so a client-side auth redirect or a session Clerk has not written yet no longer produces a signed-out state. It throws the existing "Clerk sign-in failed" error if the page leaves `protectedPath` or no user appears in time.
- Updated dependencies [c231a62]
- Updated dependencies [acf569e]
  - @neon-pixels/consent@0.10.0

## 0.9.0

### Patch Changes

- d038721: Update development dependencies to their latest minor and patch releases, and let the `db` package's optional `@electric-sql/pglite` peer range accept 0.6 alongside 0.5. Other peer dependency ranges are unchanged.
- Updated dependencies [deb64b0]
  - @neon-pixels/consent@0.9.0

## 0.8.0

### Patch Changes

- Updated dependencies [9319d71]
- Updated dependencies [fe1c913]
  - @neon-pixels/consent@0.8.0

## 0.7.0

### Patch Changes

- @neon-pixels/consent@0.7.0

## 0.6.0

### Patch Changes

- @neon-pixels/consent@0.6.0

## 0.5.0

### Patch Changes

- @neon-pixels/consent@0.5.0

## 0.4.0

### Patch Changes

- 07f6411: `createPlaywrightConfig` and `createClerkPlaywrightConfig` now return a type where `webServer` is a single object and `use` is defined, so spreading either to override one key typechecks. The README documents the spread override and how to point `baseURL` and the web server `url` at `127.0.0.1`.
- @neon-pixels/consent@0.4.0

## 0.3.0

### Minor Changes

- 5799627: Add a `/consent` entry point with `consentDeclinedStorageState`, a Playwright storage state that starts with the analytics consent choice declined, and `consentUnsetStorageState` for specs that test the banner.

### Patch Changes

- Updated dependencies [8497b77]
  - @neon-pixels/consent@0.3.0

## 0.2.0

### Minor Changes

- 87b3c47: Add the Playwright preset with a base config and a Clerk entry point that signs in once and reuses the saved session.
