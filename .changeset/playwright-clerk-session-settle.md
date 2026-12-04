---
"@neon-pixels/playwright-preset": patch
---

`authenticate` now waits, up to 15 seconds, for the page to stay on `protectedPath` and for `window.Clerk.user` to be set before saving the browser state, so a client-side auth redirect or a session Clerk has not written yet no longer produces a signed-out state. It throws the existing "Clerk sign-in failed" error if the page leaves `protectedPath` or no user appears in time.
