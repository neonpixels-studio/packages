---
"@neon-pixels/consent": minor
---

Adds `trackGoogleAnalyticsEvent(window, eventName, params?)`, which queues a gtag `event` command in the shape gtag.js requires. It does nothing until `loadGoogleAnalytics` has configured the window and after `deny()`, and never throws, so apps no longer need their own gtag queue code.
