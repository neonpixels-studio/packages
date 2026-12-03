import { describe, expect, it } from "vitest";
import {
  failAppearanceOff,
  isAppearanceOff,
  resolveAppearanceConfig,
} from "../shared/lib/index.ts";

describe("resolveAppearanceConfig", () => {
  it.each([undefined, {}, { storagePrefix: "" }])(
    "fails with a clear message when the prefix is missing (%j)",
    (input) => {
      expect(() => resolveAppearanceConfig(input)).toThrow(
        /@neon-pixels\/nuxt-ui: appConfig\.appearance\.storagePrefix is required/,
      );
    },
  );

  it("fills the optional keys", () => {
    expect(resolveAppearanceConfig({ storagePrefix: "app" })).toEqual({
      storagePrefix: "app",
      accents: [],
      defaultAccent: "",
      legacyKeys: { theme: [], accent: [] },
    });
  });

  it("rejects a default accent that is not in the list", () => {
    expect(() =>
      resolveAppearanceConfig({
        storagePrefix: "app",
        accents: ["a", "b"],
        defaultAccent: "c",
      }),
    ).toThrow(/defaultAccent must be one of/);
  });

  it("rejects accent names that are not strings", () => {
    expect(() =>
      resolveAppearanceConfig({
        storagePrefix: "app",
        accents: ["a", 1 as unknown as string],
        defaultAccent: "a",
      }),
    ).toThrow(/accents must hold non-empty strings/);
  });
});

describe("resolveAppearanceConfig with a boolean", () => {
  it("fails for `true`, naming appConfig.appearance", () => {
    expect(() => resolveAppearanceConfig(true)).toThrow(
      /appConfig\.appearance must be an object or false, not true/,
    );
  });

  it("fails for `false`, naming the caller", () => {
    expect(() => resolveAppearanceConfig(false)).toThrow(
      /resolveAppearanceConfig\(\) needs appearance, but appConfig\.appearance is false/,
    );
  });
});

describe("isAppearanceOff", () => {
  it("is true only for false", () => {
    expect(isAppearanceOff(false)).toBe(true);
    expect(isAppearanceOff(undefined)).toBe(false);
    expect(isAppearanceOff({})).toBe(false);
    expect(isAppearanceOff({ storagePrefix: "app" })).toBe(false);
  });

  it("accepts the `boolean` that Nuxt infers from `appearance: false`", () => {
    const widened = false as boolean;
    expect(isAppearanceOff(widened)).toBe(true);
  });

  it("fails for `true`, naming appConfig.appearance", () => {
    expect(() => isAppearanceOff(true)).toThrow(
      /appConfig\.appearance must be an object or false, not true/,
    );
  });
});

describe("failAppearanceOff", () => {
  it("names the caller and the option to remove", () => {
    expect(() => failAppearanceOff("useAppearance()")).toThrow(
      /@neon-pixels\/nuxt-ui: useAppearance\(\) needs appearance, but appConfig\.appearance is false\. Remove `appearance: false`/,
    );
  });
});
