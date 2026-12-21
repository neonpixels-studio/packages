---
"@neon-pixels/nuxt-ui": minor
---

`useConsent()` now returns `clearCookies()`, which expires the Google Analytics cookies (`_ga` and `_ga_*`) so an app can remove leftovers when a visitor declines without ever having granted. The behavior of `deny()` is unchanged.
