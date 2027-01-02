---
"@neon-pixels/netlify-functions": patch
---

`scheduledFunction` now logs and captures a non-2xx response from a job that has no cron monitor, and a monitored job that returns nothing records an `ok` check-in instead of throwing.
