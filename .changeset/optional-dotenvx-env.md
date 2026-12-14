---
"@neon-pixels/netlify-functions": minor
---

`scheduledFunction` takes an `env` option: `false` skips env loading, `{ file }` chooses the dotenvx file per deploy context, and `{ load }` supplies your own loader. `@dotenvx/dotenvx` is now an optional peer, imported only when it is used, and a missing install fails with an error naming it. Breaking: `loadFunctionEnv` now returns a promise, so `await` it if you call it yourself.
