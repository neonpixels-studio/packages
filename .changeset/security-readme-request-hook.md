---
"@neon-pixels/security": patch
---

The README's Nitro plugin example now sets the no-nonce policy in the `request` hook instead of `beforeResponse`, so redirects and responses a handler sends itself are no longer left without a Content-Security-Policy.
