import {
  createAppearanceController,
  createAppearanceStorage,
  createSyncRegistry,
  DEFAULT_THEME,
  isAppearanceOff,
  resolveAppearanceConfig,
  type BrowserWindow,
  type Theme,
} from "../../shared/lib/index.ts";

// Builds the one controller of this app instance. The browser half (stored
// values, system theme, other tabs) starts only after the app has mounted, so
// the first client render matches the server. Does nothing when the app set
// `appearance: false`.
export default defineNuxtPlugin((nuxtApp) => {
  const setting = useAppConfig().appearance;
  if (isAppearanceOff(setting)) {
    return;
  }
  const config = resolveAppearanceConfig(setting);
  const state = {
    theme: useState<Theme>("appearance:theme", () => DEFAULT_THEME),
    accent: useState<string>("appearance:accent", () => config.defaultAccent),
    systemDark: useState<boolean>("appearance:system-dark", () => false),
  };
  const sync = createSyncRegistry();
  const controller = createAppearanceController({
    config,
    state,
    storage: createAppearanceStorage(config),
    sync,
  });
  if (import.meta.client) {
    nuxtApp.hook("app:mounted", () => {
      controller.start(window as unknown as BrowserWindow);
    });
  }
  return {
    provide: {
      appearanceController: controller,
      appearanceSync: sync,
      appearanceConfig: config,
      appearanceState: state,
    },
  };
});
