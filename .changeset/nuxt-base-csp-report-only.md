---
"@neon-pixels/nuxt-base": minor
---

Add `runtimeConfig.csp.reportOnly` (set from `NUXT_CSP_REPORT_ONLY`, default `false`), which sends the layer's nonce policy as `Content-Security-Policy-Report-Only` instead of the enforced header, so an app can watch reports before it enforces.
