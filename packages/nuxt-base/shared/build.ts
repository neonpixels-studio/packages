// The public `./build` entry. Everything else under `shared/` is internal.
export {
  assertNoRetiredEnv,
  assertSiteUrlForBuild,
  buildClientSentryOptions,
  buildCspHeaders,
  buildRuntimeConfig,
  buildServerReplacements,
  buildServerSentryOptions,
  compileScrubPatterns,
  dropDeliberateH3Errors,
  isSecureOrigin,
  requireSiteUrlForBuild,
  resolveScrubber,
  validateSiteUrl,
} from "./lib/index.ts";
export type {
  CspHeaderOptions,
  EnvironmentRecord,
  LayerCspConfig,
  LayerRuntimeConfig,
  RetiredEnvironmentName,
  SentryOptionsInput,
  SiteUrlValidation,
} from "./lib/index.ts";
