---
"@neon-pixels/nuxt-auth": minor
---

Limit `./build` to the documented surface and drop `verifySessionToken` from `./testing`. Removed from `./build`: `looksLikeJwt`, `pathnameOf`, `AuthHttpError`, the `HTTP_*` status constants, `REVERIFICATION_WINDOW_MINUTES`, `buildAuthorizedParties`, `isRejectedCredential`, `readSessionClaims`, `createAuthStoreRegistry`, `USER_CACHE_MAX_ENTRIES`, `USER_CACHE_TTL_MS`, `assertUserId`, `hasClerkSessionCookie`, `isDeferredPath`, `reloadTargetFor`, `AUTHORIZATION_HEADER`, `bearerHeaderValue`, `resolveSessionToken`, `assertSingleClerkVue`, `packageRootOf`, `AUTH_RESOLVE_TIMEOUT_MS`, and some unused types. No other documented export changed. `getSafeReturnPath` now rejects paths under `/login/`, such as `/login/factor-one`.
