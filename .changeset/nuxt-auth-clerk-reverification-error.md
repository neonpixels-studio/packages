---
"@neon-pixels/nuxt-auth": patch
---

`useReverification` now also opens the prompt and retries once when a Clerk SDK call fails with Clerk's own `session_reverification_required` error, not only the layer's 403.
