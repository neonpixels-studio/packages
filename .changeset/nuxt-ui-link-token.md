---
"@neon-pixels/nuxt-ui": minor
---

Add an optional `--ui-link` token for link text (the consent banner's privacy link and `UiCookieSettingsLink`), falling back to `--ui-accent` so apps that do not set it render the same and get no missing-token warning. It is exported as `OPTIONAL_UI_TOKENS`. `UiCookieSettingsLink` gains an `inherit` prop that renders it with the color and text decoration of its surroundings, and the testing stub accepts it.
