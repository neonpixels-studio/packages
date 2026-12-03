---
"@neon-pixels/nuxt-ui": minor
---

Keep a theme or accent chosen after start and before `syncFromAccount()` resolves instead of overwriting it with the account's value (the account's value still applies to the other field), and pass `save()` a second argument listing the fields changed since the previous save (collapsed saves get the union). Adapters written for the one-argument form keep working. Breaking for types only: code that calls `adapter.save(snapshot)` directly must now pass the `changed` argument; adapters can use `changed` to avoid writing a field the device never loaded from the account.
