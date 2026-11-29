import {
  failAppearanceOff,
  isAppearanceOff,
  type AppearanceSyncAdapter,
} from "../../shared/lib/index.ts";

// Call it once from a client plugin. The layer never calls an API of its own.
export function defineAppearanceSync(adapter: AppearanceSyncAdapter): void {
  if (isAppearanceOff(useAppConfig().appearance)) {
    failAppearanceOff("defineAppearanceSync()");
  }
  useNuxtApp().$appearanceSync.define(adapter);
}
