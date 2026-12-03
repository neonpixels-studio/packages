import type { THEMES } from "./constants.ts";

export type Theme = (typeof THEMES)[number];
export type ResolvedTheme = Exclude<Theme, "system">;

export interface LegacyKeys {
  theme?: readonly string[];
  accent?: readonly string[];
}

export interface AppearanceConfigInput {
  storagePrefix?: string;
  accents?: readonly string[];
  defaultAccent?: string;
  legacyKeys?: LegacyKeys;
}

// `false` turns the appearance half of the layer off.
export type AppearanceSetting = AppearanceConfigInput | false;

export interface AppearanceConfig {
  storagePrefix: string;
  accents: readonly string[];
  defaultAccent: string;
  legacyKeys: Required<LegacyKeys>;
}

export interface AppearanceValues {
  theme?: Theme;
  accent?: string;
}

export interface AppearanceSnapshot {
  theme: Theme;
  accent: string;
}

export type AppearanceField = keyof AppearanceSnapshot;

export interface AppearanceSyncAdapter {
  load: () => Promise<AppearanceValues | null>;
  // `changed` lists the fields changed since the last successful save; the
  // fields of a failed save are listed again in the next call.
  save: (
    snapshot: AppearanceSnapshot,
    changed: readonly AppearanceField[],
  ) => Promise<void>;
}
