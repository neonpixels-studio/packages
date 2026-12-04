---
"@neon-pixels/scripts": patch
---

Anchor the synced gitleaks `clerk-secret-key` rule at a word boundary so identifiers that merely contain `sk_live_` or `sk_test_` (such as `task_test_...`) no longer block commits.
