---
"@neon-pixels/consent": patch
---

Stop a legacy consent value from outliving a write that storage refused: `createBrowserStorage` now reports whether a write was saved, migrating a legacy value behaves as it does for storage that throws, and `grant()` and `deny()` remove the current and legacy keys before writing.
