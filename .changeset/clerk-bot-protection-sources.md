---
"@neon-pixels/security": patch
---

Allow Clerk's bot-protection hosts (`https://*.protect.clerk.com`, with a wildcard port in `connect-src` only) in both `nuxtPolicy` and `nuxtReportOnlyPolicy`; the enforced preset previously blocked them.
