# @neon-pixels/nuxt-ui

## 1.1.1

### Patch Changes

- f2c9894: Update development dependencies; no change to the published API or peer ranges.
- Updated dependencies [f2c9894]
  - @neon-pixels/nuxt-base@1.1.2

## 1.1.0

### Minor Changes

- 4fa3306: `useConsent()` now returns `clearCookies()`, which expires the Google Analytics cookies (`_ga` and `_ga_*`) so an app can remove leftovers when a visitor declines without ever having granted. The behavior of `deny()` is unchanged.
- 633cd53: Add a `size` prop to `UiModal` (`sm` 24rem, `md` 32rem, `lg` 48rem). The default `md` keeps the current width, and every size stays clamped to the viewport.

### Patch Changes

- 3526356: Update development dependencies; no change to the published API or peer ranges.
- Updated dependencies [3526356]
  - @neon-pixels/nuxt-base@1.1.1

## 1.0.0

### Major Changes

- 9422ae8: First stable release. From 1.0.0 on, this package follows semantic versioning: a breaking change ships only in a new major version. This entry adds no code change of its own. Move your range to `^1.0.0`, and set every `scripts-version` workflow input to `1.0.0` once it is on npm.

### Patch Changes

- Updated dependencies [9422ae8]
  - @neon-pixels/consent@1.0.0
  - @neon-pixels/nuxt-base@1.0.0

## 0.14.0

### Patch Changes

- 597995f: Update development dependencies. Nothing changes for users: no runtime dependency or peer range changed.
- Updated dependencies [597995f]
  - @neon-pixels/nuxt-base@0.14.0
  - @neon-pixels/consent@0.14.0

## 0.13.0

### Minor Changes

- 4609362: Breaking: the `./build` entry now exports only the documented appearance and consent helpers. These internal values are no longer exported: `ACCENT_ATTRIBUTE`, `DARK_CLASS`, `DARK_QUERY`, `THEMES`, `nextTheme`, `browserStorage`, `failAppearanceOff`, `isAppearanceOff`, `createSaveQueue`, `hasConfiguredService`, `describeConsent`, `findMissingTokens`, `warnAboutMissingTokens`, `findInitialFocus`, `listFocusable`, `wrapTabFocus`, `createModalStack`, and `getModalStack`. No documented export changed.

### Patch Changes

- 0d7a7f5: Sibling `@neon-pixels` packages are now depended on with a caret range instead of an exact version, so an app can share one copy of each layer when its `@neon-pixels` packages are on the same minor version (before 1.0).
- Updated dependencies [0d7a7f5]
- Updated dependencies [a011deb]
  - @neon-pixels/nuxt-base@0.13.0
  - @neon-pixels/consent@0.13.0

## 0.12.0

### Minor Changes

- d6e6041: Add `@neon-pixels/nuxt-ui/testing/components` and `@neon-pixels/nuxt-ui/testing/composables`, package entries for the layer's real components and the `useConsent` and `useAppearance` composables, so unit tests no longer import them by file path.

### Patch Changes

- @neon-pixels/nuxt-base@0.12.0
  - @neon-pixels/consent@0.12.0

## 0.11.0

### Patch Changes

- 7e350ed: Update development dependencies (fallow 3.52, nuxt 4.7.1, vitest 5.1) and adapt tests to them.
- Updated dependencies [7e350ed]
- Updated dependencies [02bbeb6]
  - @neon-pixels/nuxt-base@0.11.0
  - @neon-pixels/consent@0.11.0

## 0.10.0

### Minor Changes

- f4e07a9: Add an optional `--ui-link` token for link text (the consent banner's privacy link and `UiCookieSettingsLink`), falling back to `--ui-accent` so apps that do not set it render the same and get no missing-token warning. It is exported as `OPTIONAL_UI_TOKENS`. `UiCookieSettingsLink` gains an `inherit` prop that renders it with the color and text decoration of its surroundings, and the testing stub accepts it.
- 9f8eb37: Keep a theme or accent chosen after start and before `syncFromAccount()` resolves instead of overwriting it with the account's value (the account's value still applies to the other field), and pass `save()` a second argument listing the fields changed since the previous save (collapsed saves get the union). Adapters written for the one-argument form keep working. Breaking for types only: code that calls `adapter.save(snapshot)` directly must now pass the `changed` argument; adapters can use `changed` to avoid writing a field the device never loaded from the account.
- 1c6e785: `UiModal` has an opt-in `closable` prop that adds a close button to the header, with a `close-label` prop for its accessible name (default "Close"). It closes the modal like Escape and emits `close` with the new reason `"close-button"`. It is not shown when `dismissible` is `false`. The `UiModal` testing stub accepts both props. Code that handles `ModalCloseReason` exhaustively needs a `"close-button"` case.

### Patch Changes

- 94cc719: Typecheck the layer in an app that sets `appearance: false`. `isAppearanceOff` and `resolveAppearanceConfig` now accept the `boolean` Nuxt can infer from `defineAppConfig({ appearance: false })`, and `appearance: true` fails at run time with a message that names `appConfig.appearance`.
- 0933f71: `UiModal` now stays open when the browser closes a non-dismissible dialog (for example a second Escape with focus outside the panel): it shows the dialog again and emits neither `update:open` nor `close`. The dialog also sets `margin: auto`, so it stays centered under a stylesheet that zeroes element margins.
- Updated dependencies [c231a62]
- Updated dependencies [acf569e]
- Updated dependencies [a5b021a]
- Updated dependencies [3b2764a]
  - @neon-pixels/consent@0.10.0
  - @neon-pixels/nuxt-base@0.10.0

## 0.9.0

### Minor Changes

- d1df276: Add `appearance: false` to app config for an app that handles light and dark mode itself. The layer then adds no pre-paint script, never writes the `dark` class, `data-accent`, or the appearance storage keys, and `useAppearance()` and `defineAppearanceSync()` throw an error naming the option. Consent and the components keep working.

### Patch Changes

- d038721: Update development dependencies to their latest minor and patch releases, and let the `db` package's optional `@electric-sql/pglite` peer range accept 0.6 alongside 0.5. Other peer dependency ranges are unchanged.
- Updated dependencies [deb64b0]
- Updated dependencies [d038721]
  - @neon-pixels/consent@0.9.0
  - @neon-pixels/nuxt-base@0.9.0

## 0.8.0

### Minor Changes

- 9319d71: `@neon-pixels/consent` now exports `createBrowserStorage(resolveStorage)`, a storage wrapper that never throws when the browser blocks storage. `@neon-pixels/nuxt-ui` uses it and no longer exports (breaking) `createResilientStorage`.
- fe1c913: `@neon-pixels/consent` now exposes `hadGrant` (true after any earlier grant, including an expired one or one hidden by a privacy signal) and `clearCookies()` (expires `_ga` cookies without recording a denial). `@neon-pixels/nuxt-ui` uses them to clear `_ga` cookies on mount for an expired grant or a grant hidden by a privacy signal, without storing a denial (a signal visitor's stored grant is no longer overwritten with a denial).

### Patch Changes

- Updated dependencies [9319d71]
- Updated dependencies [fe1c913]
- Updated dependencies [96fa3df]
- Updated dependencies [0751204]
  - @neon-pixels/consent@0.8.0
  - @neon-pixels/nuxt-base@0.8.0

## 0.7.0

### Minor Changes

- f1dd635: Add `UiModal`, `UiField`, `UiInput`, `UiTextarea`, `UiButton`, `UiConsentBanner`, and `UiCookieSettingsLink`, styled from ten `--ui-*` CSS variables (`UI_TOKENS`), with test stubs at `@neon-pixels/nuxt-ui/testing`.
- 84a3e7b: Add consent wiring: `useConsent()` with hydration-safe state, Google Analytics loaded only after a grant, Sentry session replay started and stopped with the choice, privacy-signal handling, and cross-tab updates. Breaking: an app that sets a measurement id or a Sentry DSN must now set `appConfig.consent.app`.

### Patch Changes

- @neon-pixels/consent@0.7.0
  - @neon-pixels/nuxt-base@0.7.0

## 0.6.0

### Minor Changes

- 33e691a: Add the `@neon-pixels/nuxt-ui` Nuxt layer with light and dark mode, accent colors, `useAppearance()`, and a script that sets them before the first paint.

### Patch Changes

- @neon-pixels/nuxt-base@0.6.0
