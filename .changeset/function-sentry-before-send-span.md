---
"@neon-pixels/netlify-functions": minor
---

`initFunctionSentry` and `scheduledFunction` now accept and forward `beforeSendSpan` and `traceLifecycle`, so a scrubber can see the spans Sentry 11 streams by default. The missing-scrubber warning names `beforeSendSpan` for the `"stream"` lifecycle and `beforeSendTransaction` for `"static"`.

Configs that pass `beforeSend` and `beforeSendTransaction` with tracing on but no `beforeSendSpan` now log the warning under the default lifecycle; add `beforeSendSpan` (for example `scrubSpan` from `@neon-pixels/sentry`).
