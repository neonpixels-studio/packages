import { resolveSentryEnvironment } from "@neon-pixels/sentry";
import type { EnvironmentRecord } from "./environment.ts";
import {
  buildDefaultCspConfig,
  isReportOnlyEnabled,
  type LayerCspConfig,
} from "./csp.ts";

// nitro.replace rewrites these reads verbatim in every server module, and the
// ./build entry can be imported from server code, so the names are assembled
// from parts here and never spelled out in one piece.
const ENVIRONMENT_READ_PREFIX = ["process", "env"].join(".");

function environmentRead(name: string): string {
  return `${ENVIRONMENT_READ_PREFIX}.${name}`;
}

export const SCRUB_PATTERNS_ENVIRONMENT_NAME = environmentRead(
  "SENTRY_SCRUB_PATTERNS",
);

export type LayerRuntimeConfig = {
  databaseUrl: string;
  csp: LayerCspConfig;
  public: {
    siteUrl: string;
    sentry: { dsn: string; environment: string; scrubPatterns: string[] };
  };
};

/**
 * Values are read at build time. Netlify does not pass build-time variables to
 * functions at run time, so they are fixed into the build here.
 */
export function buildRuntimeConfig(
  environment: EnvironmentRecord,
): LayerRuntimeConfig {
  return {
    databaseUrl: environment.E2E_DATABASE_URL || environment.DATABASE_URL || "",
    csp: {
      ...buildDefaultCspConfig(),
      reportOnly: isReportOnlyEnabled(environment.NUXT_CSP_REPORT_ONLY),
    },
    public: {
      siteUrl: environment.NUXT_PUBLIC_SITE_URL || "",
      sentry: {
        dsn: environment.SENTRY_DSN || "",
        environment: resolveSentryEnvironment({
          netlifyContext: environment.CONTEXT,
          isE2e: Boolean(environment.E2E_DATABASE_URL),
        }),
        scrubPatterns: [],
      },
    },
  };
}

/**
 * The server start-up file runs before `useRuntimeConfig()` exists, so it reads
 * `process.env` and these literals replace those reads in the server bundle.
 * The pattern list is baked separately, from the merged config, see
 * `scrubPatternsModule` in nuxt.config.ts.
 */
export function buildServerReplacements(
  sentry: Pick<LayerRuntimeConfig["public"]["sentry"], "dsn" | "environment">,
): Record<string, string> {
  return {
    [environmentRead("SENTRY_DSN")]: JSON.stringify(sentry.dsn),
    [environmentRead("SENTRY_ENVIRONMENT")]: JSON.stringify(sentry.environment),
  };
}
