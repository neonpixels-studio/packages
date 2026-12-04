import { PACKAGE_LABEL } from "./constants.ts";
import type {
  AppearanceConfig,
  AppearanceConfigInput,
  AppearanceSetting,
} from "./types.ts";

const APPEARANCE_TRUE_MESSAGE =
  "appConfig.appearance must be an object or false, not true. Set `appearance: { storagePrefix: 'myapp' }`, or `appearance: false` to turn it off.";

function fail(message: string): never {
  throw new Error(`${PACKAGE_LABEL}: ${message}`);
}

function nonEmptyStrings(value: unknown, name: string): readonly string[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    return fail(`appConfig.appearance.${name} must be a list of strings.`);
  }
  const everyName = value.every(
    (entry) => typeof entry === "string" && entry !== "",
  );
  if (!everyName) {
    return fail(`appConfig.appearance.${name} must hold non-empty strings.`);
  }
  return Object.freeze([...value]);
}

function checkDefaultAccent(
  accents: readonly string[],
  defaultAccent: string,
): void {
  if (accents.length === 0 || accents.includes(defaultAccent)) {
    return;
  }
  fail(
    `appConfig.appearance.defaultAccent must be one of appConfig.appearance.accents (${accents.join(", ")}).`,
  );
}

// Nuxt infers the app config type from `defineAppConfig({ appearance: false })`
// and can widen `false` to `boolean`, so the input accepts `boolean`. `true`
// has no meaning and fails here rather than being read as a config object.
export function isAppearanceOff(
  input: AppearanceSetting | boolean | undefined,
): input is false {
  if (input === true) {
    return fail(APPEARANCE_TRUE_MESSAGE);
  }
  return input === false;
}

// Throws for code that needs appearance when the app switched it off.
export function failAppearanceOff(what: string): never {
  return fail(
    `${what} needs appearance, but appConfig.appearance is false. Remove \`appearance: false\` from app.config.ts, or stop calling ${what}.`,
  );
}

// Throws a message that names the missing key, so a misconfigured app fails on first use.
export function resolveAppearanceConfig(
  input: AppearanceConfigInput | boolean | undefined,
): AppearanceConfig {
  if (input === true) {
    return fail(APPEARANCE_TRUE_MESSAGE);
  }
  if (input === false) {
    return failAppearanceOff("resolveAppearanceConfig()");
  }
  const storagePrefix = input?.storagePrefix;
  if (typeof storagePrefix !== "string" || storagePrefix === "") {
    fail(
      "appConfig.appearance.storagePrefix is required. Set it to a short string, for example `appearance: { storagePrefix: 'myapp' }` in app.config.ts.",
    );
  }
  const accents = nonEmptyStrings(input?.accents, "accents");
  const defaultAccent = input?.defaultAccent ?? "";
  checkDefaultAccent(accents, defaultAccent);
  return {
    storagePrefix,
    accents,
    defaultAccent: accents.length === 0 ? "" : defaultAccent,
    legacyKeys: {
      theme: nonEmptyStrings(input?.legacyKeys?.theme, "legacyKeys.theme"),
      accent: nonEmptyStrings(input?.legacyKeys?.accent, "legacyKeys.accent"),
    },
  };
}

export function themeStorageKey(config: AppearanceConfig): string {
  return `${config.storagePrefix}:theme`;
}

export function accentStorageKey(config: AppearanceConfig): string {
  return `${config.storagePrefix}:accent`;
}
