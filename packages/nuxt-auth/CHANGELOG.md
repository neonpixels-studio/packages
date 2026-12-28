# @neon-pixels/nuxt-auth

## 1.2.0

### Minor Changes

- 47b0cc5: Preflight answers for native app origins now send `Access-Control-Max-Age: 7200`, so the webview repeats them less often. A max age the app already sets on the path is kept.

### Patch Changes

- f2c9894: Update development dependencies; no change to the published API or peer ranges.
- Updated dependencies [f2c9894]
  - @neon-pixels/nuxt-base@1.1.2

## 1.1.0

### Minor Changes

- 122b409: Add `runtimeConfig.public.auth.apiOrigin` (or `NUXT_PUBLIC_AUTH_API_ORIGIN`): the client also adds the session token to `/api` requests to that one origin, for native shells that call the API cross-origin. An invalid value fails the build or app startup. Unset, only same-origin requests get the token, as before.
- 6b21de0: Answer CORS preflights on `/api` and set CORS headers, including on error responses, for origins listed in `runtimeConfig.auth.nativeOrigins`. If your app has its own CORS handling for these origins, remove it.
- c187e3f: Add the opt-in `runtimeConfig.auth.nativeOrigins` option, so a native app shell can authenticate `/api` requests with Clerk native-mode session tokens, which have no `azp` claim. `verifySessionToken` takes the request's `Origin` as an optional second argument.

## 1.0.2

### Patch Changes

- 3526356: Update development dependencies; no change to the published API or peer ranges.
- Updated dependencies [3526356]
  - @neon-pixels/nuxt-base@1.1.1

## 1.0.1

### Patch Changes

- e5b45e9: `verifySessionToken` now logs one warning per process and rejection reason, naming the config value that most likely caused it, so a wrong secret key or site URL no longer looks like every user being signed out. The token and keys are never logged.
- Updated dependencies [dec1227]
  - @neon-pixels/nuxt-base@1.1.0

## 1.0.0

### Major Changes

- 9422ae8: First stable release. From 1.0.0 on, this package follows semantic versioning: a breaking change ships only in a new major version. This entry adds no code change of its own. Move your range to `^1.0.0`, and set every `scripts-version` workflow input to `1.0.0` once it is on npm.

### Patch Changes

- Updated dependencies [9422ae8]
  - @neon-pixels/nuxt-base@1.0.0

## 0.14.0

### Patch Changes

- 597995f: Update development dependencies. Nothing changes for users: no runtime dependency or peer range changed.
- Updated dependencies [597995f]
  - @neon-pixels/nuxt-base@0.14.0

## 0.13.0

### Minor Changes

- 82a97f6: Limit `./build` to the documented surface and drop `verifySessionToken` from `./testing`. Removed from `./build`: `looksLikeJwt`, `pathnameOf`, `AuthHttpError`, the `HTTP_*` status constants, `REVERIFICATION_WINDOW_MINUTES`, `buildAuthorizedParties`, `isRejectedCredential`, `readSessionClaims`, `createAuthStoreRegistry`, `USER_CACHE_MAX_ENTRIES`, `USER_CACHE_TTL_MS`, `assertUserId`, `hasClerkSessionCookie`, `isDeferredPath`, `reloadTargetFor`, `AUTHORIZATION_HEADER`, `bearerHeaderValue`, `resolveSessionToken`, `assertSingleClerkVue`, `packageRootOf`, `AUTH_RESOLVE_TIMEOUT_MS`, and some unused types. No other documented export changed. `getSafeReturnPath` now rejects paths under `/login/`, such as `/login/factor-one`.

### Patch Changes

- 0d7a7f5: Sibling `@neon-pixels` packages are now depended on with a caret range instead of an exact version, so an app can share one copy of each layer when its `@neon-pixels` packages are on the same minor version (before 1.0).
- Updated dependencies [0d7a7f5]
- Updated dependencies [a011deb]
  - @neon-pixels/nuxt-base@0.13.0

## 0.12.0

### Minor Changes

- aa824ca: The layer's own 403 responses now carry a stable `data.code`: `account_deleted` for a deleted account and `signups_disabled` when sign-ups are off, exported as `ACCOUNT_DELETED_CODE` and `SIGNUPS_DISABLED_CODE` from `@neon-pixels/nuxt-auth/build`. Status codes and messages are unchanged. Apps using `errorData` see `code` added to these two responses unless their function sets its own `code`.

### Patch Changes

- @neon-pixels/nuxt-base@0.12.0

## 0.11.0

### Patch Changes

- 7e350ed: Update development dependencies (fallow 3.52, nuxt 4.7.1, vitest 5.1) and adapt tests to them.
- Updated dependencies [7e350ed]
- Updated dependencies [02bbeb6]
  - @neon-pixels/nuxt-base@0.11.0

## 0.10.0

### Minor Changes

- 28ad55c: Add the auto-imported `useReturnPath()` composable, which keeps the safe `return_to` path through Clerk's multi-step sign-in (where the query parameter is dropped after the first step). The README login example now uses it.
- 5c57b93: Add a `./testing` entry that re-exports `requireAuth`, `assertRecentReverification`, and `verifySessionToken` and adds `buildSessionAuthContext` for building a session auth context, so an app's unit tests can import them by package name. `./build` now also exports `isClerkWebhookRequest` and the `AuthErrorDetails` and `ClerkWebhookPayload` types.

### Patch Changes

- a501a13: `useReverification` now also opens the prompt and retries once when a Clerk SDK call fails with Clerk's own `session_reverification_required` error, not only the layer's 403.
- Updated dependencies [a5b021a]
- Updated dependencies [3b2764a]
  - @neon-pixels/nuxt-base@0.10.0

## 0.9.0

### Patch Changes

- d038721: Update development dependencies to their latest minor and patch releases, and let the `db` package's optional `@electric-sql/pglite` peer range accept 0.6 alongside 0.5. Other peer dependency ranges are unchanged.
- 9c54d80: Classify API requests on a normalized pathname (percent-decoded once, repeated slashes collapsed, `/api` matched case-insensitively), so spellings like `/API/x` or `/%61pi/x` get API handling instead of being treated as pages. `isPublicApiPath` now receives that normalized pathname.

  A path with a malformed percent escape is now treated as an API path, and a path with an encoded slash, a backslash, or a dot segment is never exempted (and is an API path when it has an `api` segment) from authentication.

- dfb58f4: Never defer Clerk on a request whose URL carries a `__clerk`-prefixed query parameter (`__clerk_handshake`, `__clerk_db_jwt`, and the rest). Such a request is mid-handshake and usually has no session cookie yet, so a listed page used to skip `clerkMiddleware` and leave the handshake unfinished. The server middleware and the client plugin now both read the query string, so they agree. `shouldDeferClerk` takes an optional fourth `search` argument, and `hasClerkQueryParameter` is exported. Navigating to a listed page whose URL carries a `__clerk` parameter is now a full page load, so Clerk is installed for it.
- Updated dependencies [d038721]
  - @neon-pixels/nuxt-base@0.9.0

## 0.8.0

### Minor Changes

- efc2571: Add an optional `errorData` function to the store passed to `defineAuthUsers`, so an app can shape the `data` of the 401, 403, and 503 responses the layer sends.

### Patch Changes

- 62a98a1: Server-rendered pages now enforce `auth.authorizedParties` like `/api` does, so a session issued for another origin renders signed out.
- Updated dependencies [96fa3df]
- Updated dependencies [0751204]
  - @neon-pixels/nuxt-base@0.8.0

## 0.7.0

### Minor Changes

- 71f4c82: Add a verified Clerk webhook route at `POST /api/webhooks/clerk`: it clears a deleted user from the cache and passes every verified event to the `clerk:webhook` Nitro hook. An app with its own `server/api/webhooks/clerk.post.ts` overrides the layer's route: delete it and move its logic into a `clerk:webhook` handler. Adds `@sentry/nuxt` as a peer dependency, already required by `@neon-pixels/nuxt-base`.
- ee06da6: Add the client side of Clerk authentication: a Clerk plugin that can skip public pages for signed-out visitors (`runtimeConfig.public.auth.deferredPaths`), the `useClerkAuth`, `useClerkUser`, `useClerkInstance`, `useSignOut`, `useAuthResolved`, `useAuthHeaders`, and `useReverification` composables, an `auth` route middleware with `buildLoginPath` and `getSafeReturnPath`, the session token on same-origin `/api/` requests, and `ReverificationCancelledError`. The layer removes `@clerk/nuxt`'s own plugin and its `useAuth`, `useUser`, and `useClerk` auto-imports. It now has `@clerk/vue` and `vue` as peer dependencies.

### Patch Changes

- @neon-pixels/nuxt-base@0.7.0

## 0.6.0

### Minor Changes

- e7763b4: Add a Nuxt layer for Clerk server authentication: bearer token middleware, session token verification, user resolution with a short cache, and a reverification check.

### Patch Changes

- @neon-pixels/nuxt-base@0.6.0
