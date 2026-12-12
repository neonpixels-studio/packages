---
"@neon-pixels/nuxt-ui": minor
---

Breaking: the `./build` entry now exports only the documented appearance and consent helpers. These internal values are no longer exported: `ACCENT_ATTRIBUTE`, `DARK_CLASS`, `DARK_QUERY`, `THEMES`, `nextTheme`, `browserStorage`, `failAppearanceOff`, `isAppearanceOff`, `createSaveQueue`, `hasConfiguredService`, `describeConsent`, `findMissingTokens`, `warnAboutMissingTokens`, `findInitialFocus`, `listFocusable`, `wrapTabFocus`, `createModalStack`, and `getModalStack`. No documented export changed.
