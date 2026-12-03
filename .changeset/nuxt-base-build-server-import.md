---
"@neon-pixels/nuxt-base": patch
---

The `./build` entry can now be imported from server code: no module it reaches spells out the `process.env.SENTRY_*` text that `nitro.replace` rewrites.
