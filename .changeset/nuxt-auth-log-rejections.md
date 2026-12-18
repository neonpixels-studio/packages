---
"@neon-pixels/nuxt-auth": patch
---

`verifySessionToken` now logs one warning per process and rejection reason, naming the config value that most likely caused it, so a wrong secret key or site URL no longer looks like every user being signed out. The token and keys are never logged.
