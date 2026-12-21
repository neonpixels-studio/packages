---
"@neon-pixels/security": minor
---

Add an `analytics` option to `writeHeadersFile` that allows the same Google Analytics hosts as `nuxtPolicy`, so a static site no longer lists them by hand. The host lists now live in one module that both presets share.
