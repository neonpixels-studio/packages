---
"@neon-pixels/security": patch
---

Allow Clerk's bot-protection hosts in both Nuxt presets: `https://*.protect.clerk.com` in `script-src` and `frame-src`, and `https://*.protect.clerk.com:*` in `connect-src` (the only wildcard port). `nuxtPolicy` previously blocked them; `nuxtReportOnlyPolicy` now uses the wildcard instead of `cdn.protect.clerk.com` and `*.client.protect.clerk.com`.
