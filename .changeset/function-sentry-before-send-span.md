---
"@neon-pixels/netlify-functions": minor
---

`initFunctionSentry` and `scheduledFunction` now accept and forward `beforeSendSpan` and `traceLifecycle`, so a scrubber can see the spans Sentry 11 streams by default. The missing-scrubber warning names `beforeSendSpan` for the `"stream"` lifecycle and `beforeSendTransaction` for `"static"`.
