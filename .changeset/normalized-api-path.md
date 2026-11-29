---
"@neon-pixels/nuxt-auth": patch
---

Classify API requests on a normalized pathname (percent-decoded once, repeated slashes collapsed, `/api` matched case-insensitively), so spellings like `/API/x` or `/%61pi/x` get API handling instead of being treated as pages. `isPublicApiPath` now receives that normalized pathname.
