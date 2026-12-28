---
"@neon-pixels/scripts": patch
---

`np-audit-gate` now limits each audit attempt to 90 seconds and retries a registry error, a timeout, or an unusable report twice before failing. A missing package manager or oversized output fails at once.
