---
"@neon-pixels/security": patch
---

Allow `https://www.google.com` in `connect-src` when `analytics` is enabled, so Google Analytics 4 measurement requests to its `/g/collect` endpoint are no longer blocked.
