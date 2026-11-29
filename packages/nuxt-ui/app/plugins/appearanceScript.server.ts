import {
  buildAppearanceScript,
  isAppearanceOff,
  resolveAppearanceConfig,
} from "../../shared/lib/index.ts";

// Runs in the head before the page paints. The nonce plugin from nuxt-base
// stamps this tag like every other script unhead resolves. Adds nothing when
// the app set `appearance: false`.
export default defineNuxtPlugin(() => {
  const setting = useAppConfig().appearance;
  if (isAppearanceOff(setting)) {
    return;
  }
  const config = resolveAppearanceConfig(setting);
  useHead({
    script: [
      {
        key: "neon-pixels-appearance",
        innerHTML: buildAppearanceScript(config),
        tagPosition: "head",
        tagPriority: "critical",
      },
    ],
  });
});
