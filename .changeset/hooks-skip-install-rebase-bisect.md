---
"@neon-pixels/scripts": patch
---

The synced `post-checkout` hook no longer runs `npm install` during a rebase or bisect, and both hooks warn instead of failing the Git command when `npm install` fails.
