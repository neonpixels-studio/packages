---
"@neon-pixels/netlify-functions": minor
---

`initFunctionSentry` and `scheduledFunction` accept a `release`, so Sentry events from functions carry one and an issue resolved in the next release reopens when the error continues after the deploy.
