# @neon-pixels/security

## 0.13.0

### Patch Changes

- 3cc5b08: Allow `https://www.google.com` in `connect-src` when `analytics` is enabled, so Google Analytics 4 measurement requests to its `/g/collect` endpoint are no longer blocked.

## 0.12.0

### Minor Changes

- ef1d818: Add `sentryReportEndpointFromDsn(dsn, { environment })` to build Sentry's CSP report endpoint from a DSN, for `writeHeadersFile({ reportEndpoint })`.

## 0.11.0

No changes in this release.

## 0.10.0

### Patch Changes

- 17522ca: Allow Clerk's bot-protection hosts in both Nuxt presets: `https://*.protect.clerk.com` in `script-src` and `frame-src`, and `https://*.protect.clerk.com:*` in `connect-src` (the only wildcard port). `nuxtPolicy` previously blocked them; `nuxtReportOnlyPolicy` now uses the wildcard instead of `cdn.protect.clerk.com` and `*.client.protect.clerk.com`.
- 40ad252: The README's Nitro plugin example now sets the no-nonce policy in the `request` hook instead of `beforeResponse`, so redirects and responses a handler sends itself are no longer left without a Content-Security-Policy.

## 0.9.0

No changes in this release.

## 0.8.0

No changes in this release.

## 0.7.0

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.0

### Minor Changes

- c573044: Add `nuxtPolicy`, an enforced nonce-based Content-Security-Policy preset for Nuxt apps, plus the framework-free helpers to apply the nonce: `addNonceToScripts`, `addNonceToScriptTags`, and `nonceForContext`. `generateCspNonce` and the Clerk origin helper no longer depend on Node built-ins, so they also run in edge runtimes.
- 6428a25: Add `reportOnly` to `writeHeadersFile` in `@neon-pixels/security/netlify`: it writes the hashed policy as `Content-Security-Policy-Report-Only` next to an existing policy, accepts an https `reportEndpoint` on another origin, and returns inline markup that cannot be hashed as `unhashable` instead of throwing.

## 0.4.0

No changes in this release.

## 0.3.0

### Minor Changes

- f3fd8d9: Add @neon-pixels/security: baseline security headers, a Content-Security-Policy builder with a Nuxt report-only preset, a Netlify build step that writes a hashed `_headers` file for static sites, and a CSP report parser with request size limits.
