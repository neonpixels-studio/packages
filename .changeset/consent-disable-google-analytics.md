---
"@neon-pixels/consent": minor
---

Export `disableGoogleAnalytics(window, measurementId)`, which turns Google Analytics off for a measurement id by setting the `ga-disable-<id>` flag without writing to storage or cookies. `deny()` uses it internally and behaves as before.
