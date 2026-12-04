---
"@neon-pixels/nuxt-ui": minor
---

`UiModal` has an opt-in `closable` prop that adds a close button to the header, with a `close-label` prop for its accessible name (default "Close"). It closes the modal like Escape and emits `close` with the new reason `"close-button"`. It is not shown when `dismissible` is `false`. The `UiModal` testing stub accepts both props. Code that handles `ModalCloseReason` exhaustively needs a `"close-button"` case.
