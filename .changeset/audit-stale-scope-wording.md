---
"@neon-pixels/scripts": patch
---

`np-audit-gate` no longer tells you to remove a stale allowlist entry in a production-only run, where an entry for a dev-only advisory always looks stale. The warning and step summary now say the entry matched nothing in production dependencies and an `--include-dev` run may still need it. An `--include-dev` run still reports stale entries as safe to remove.
