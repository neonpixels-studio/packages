---
"@neon-pixels/nuxt-auth": minor
---

The layer's own 403 responses now carry a stable `data.code`: `account_deleted` for a deleted account and `signups_disabled` when sign-ups are off, exported as `ACCOUNT_DELETED_CODE` and `SIGNUPS_DISABLED_CODE` from `@neon-pixels/nuxt-auth/build`. Status codes and messages are unchanged. Apps using `errorData` see `code` added to these two responses unless their function sets its own `code`.
