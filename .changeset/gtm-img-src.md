---
"@neon-pixels/security": patch
---

Allow https://www.googletagmanager.com in `img-src` when `analytics` is on, so the image beacons gtag.js sends are no longer blocked by `nuxtPolicy` or `nuxtReportOnlyPolicy`.
