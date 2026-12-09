---
"@neon-pixels/scripts": patch
---

The synced `post-checkout` hook no longer runs `npm install` during a rebase or bisect, and no longer fails the checkout when `npm install` fails; both hooks print a warning to run it by hand.
