---
"@neon-pixels/nuxt-auth": minor
---

Add `runtimeConfig.public.auth.apiOrigin` (or `NUXT_PUBLIC_AUTH_API_ORIGIN`): the client also adds the session token to `/api` requests to that one origin, for native shells that call the API cross-origin. An invalid value fails the build or app startup. Unset, only same-origin requests get the token, as before.
