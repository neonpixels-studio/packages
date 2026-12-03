---
"@neon-pixels/nuxt-ui": patch
---

`UiModal` now stays open when the browser closes a non-dismissible dialog (for example a second Escape with focus outside the panel): it shows the dialog again and emits neither `update:open` nor `close`. The dialog also sets `margin: auto`, so it stays centered under a stylesheet that zeroes element margins.
