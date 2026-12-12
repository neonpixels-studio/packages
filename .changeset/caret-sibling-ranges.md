---
"@neon-pixels/nuxt-auth": patch
"@neon-pixels/nuxt-ui": patch
"@neon-pixels/nuxt-base": patch
---

Sibling `@neon-pixels` packages are now depended on with a caret range instead of an exact version, so an app can share one copy of each layer when its `@neon-pixels` packages are on the same minor version (before 1.0).
