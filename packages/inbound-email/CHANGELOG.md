# @neon-pixels/inbound-email

## 1.1.0

### Minor Changes

- ae3125b: Export `isSenderVerified`, which says whether an email's `authentication` results back its `From` address, and document what each SPF, DKIM, and DMARC result means.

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

### Patch Changes

- 7e350ed: Update development dependencies (fallow 3.52, nuxt 4.7.1, vitest 5.1) and adapt tests to them.

## 0.10.0

No changes in this release.

## 0.9.0

### Patch Changes

- 3be456c: Update the svix dev dependency used by the tests to v2; nothing changes at runtime.

## 0.8.0

No changes in this release.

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

- ae7eb37: Add @neon-pixels/inbound-email: verify Resend inbound webhooks, fetch the received message, and find the address it was delivered to.
