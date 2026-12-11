import { describe, expect, it } from "vitest";
import * as buildEntry from "@neon-pixels/nuxt-base/build";

const PUBLIC_VALUES = [
  "assertNoRetiredEnv",
  "assertSiteUrlForBuild",
  "buildClientSentryOptions",
  "buildCspHeaders",
  "buildRuntimeConfig",
  "buildServerReplacements",
  "buildServerSentryOptions",
  "compileScrubPatterns",
  "dropDeliberateH3Errors",
  "isSecureOrigin",
  "requireSiteUrlForBuild",
  "resolveScrubber",
  "validateSiteUrl",
];

describe("the ./build entry", () => {
  it("exports exactly the documented helpers", () => {
    expect(Object.keys(buildEntry).sort()).toEqual(PUBLIC_VALUES);
  });
});
