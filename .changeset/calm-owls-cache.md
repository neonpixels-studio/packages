---
"@neon-pixels/nuxt-auth": minor
---

Preflight answers for native app origins now send `Access-Control-Max-Age: 7200`, so the webview repeats them less often. A max age the app already sets on the path is kept.
