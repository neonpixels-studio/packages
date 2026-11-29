---
"@neon-pixels/nuxt-auth": patch
---

Classify API requests on a normalized pathname (percent-decoded once, repeated slashes collapsed, `/api` matched case-insensitively), so spellings like `/API/x` or `/%61pi/x` get API handling instead of being treated as pages. `isPublicApiPath` now receives that normalized pathname.

A path with a malformed percent escape is now treated as an API path, and a path with an encoded slash, a backslash, or a dot segment is never exempted (and is an API path when it has an `api` segment) from authentication.
