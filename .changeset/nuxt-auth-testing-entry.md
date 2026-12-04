---
"@neon-pixels/nuxt-auth": minor
---

Add a `./testing` entry that re-exports `requireAuth`, `assertRecentReverification`, and `verifySessionToken` and adds `buildSessionAuthContext` for building a session auth context, so an app's unit tests can import them by package name. `./build` now also exports `isClerkWebhookRequest` and the `AuthErrorDetails` and `ClerkWebhookPayload` types.
