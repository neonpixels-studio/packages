---
"@neon-pixels/nuxt-auth": patch
---

Never defer Clerk on a request whose URL carries a `__clerk`-prefixed query parameter (`__clerk_handshake`, `__clerk_db_jwt`, and the rest). Such a request is mid-handshake and usually has no session cookie yet, so a listed page used to skip `clerkMiddleware` and leave the handshake unfinished. The server middleware and the client plugin now both read the query string, so they agree. `shouldDeferClerk` takes an optional fourth `search` argument, and `hasClerkQueryParameter` is exported. Navigating to a listed page whose URL carries a `__clerk` parameter is now a full page load, so Clerk is installed for it.
