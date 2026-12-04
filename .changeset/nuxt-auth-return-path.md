---
"@neon-pixels/nuxt-auth": minor
---

Add the auto-imported `useReturnPath()` composable, which keeps the safe `return_to` path through Clerk's multi-step sign-in (where the query parameter is dropped after the first step). The README login example now uses it.
