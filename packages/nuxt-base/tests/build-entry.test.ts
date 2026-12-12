import { describe, expect, it } from "vitest";
import * as buildEntry from "@neon-pixels/nuxt-base/build";
import type {
  CspHeaderOptions,
  EnvironmentRecord,
  LayerCspConfig,
  LayerRuntimeConfig,
  RetiredEnvironmentName,
  SentryOptionsInput,
  SiteUrlValidation,
} from "@neon-pixels/nuxt-base/build";

// A dropped type fails `pnpm typecheck`, since Object.keys cannot see types.
export type PublicTypes = [
  CspHeaderOptions,
  EnvironmentRecord,
  LayerCspConfig,
  LayerRuntimeConfig,
  RetiredEnvironmentName,
  SentryOptionsInput,
  SiteUrlValidation,
];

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
