---
"@neon-pixels/nuxt-base": minor
---

Session Replay now records only while the page URL has no query string or fragment, so one-time codes in OAuth callbacks and signed URLs never reach a replay; leaving such a URL starts a new replay.
