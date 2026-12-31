---
"@neon-pixels/db": minor
---

`createDatabase` and `createCachedDatabase` now retry a query or batch that Neon refuses with "Too many database connection attempts" (up to 3 times, adding at most 700 ms of waiting). Pass `{ connectionRetry: false }` to turn it off, for example if your app already retries this refusal itself.
