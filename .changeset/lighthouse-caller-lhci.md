---
"@neon-pixels/scripts": minor
---

The reusable `lighthouse.yml` now runs the caller's own installed `@lhci/cli` (a pinned version when the caller has none) instead of the bundled Lighthouse CI action, so audit scores match the caller's own `lhci autorun`.
