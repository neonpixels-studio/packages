---
"@neon-pixels/nuxt-auth": minor
---

Add the opt-in `runtimeConfig.auth.nativeOrigins` option, so a native app shell can authenticate `/api` requests with Clerk native-mode session tokens, which have no `azp` claim. `verifySessionToken` takes the request's `Origin` as an optional second argument.
