---
"@neon-pixels/rate-limit": minor
---

Add a `clock: "database"` option to `createPostgresStore` that decides window start, end, and reset with the database's `now()`, so every instance sharing the table uses one clock. The default stays `"caller"`.
