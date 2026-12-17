import {
  buildContentSecurityPolicy,
  mergeCspDirectives,
  nuxtPolicy,
  withReporting,
  type CspDirectives,
} from "@neon-pixels/security";

export const CSP_HEADER = "Content-Security-Policy";
// @neon-pixels/security keeps its report-only header name private, so the layer names it here.
export const REPORT_ONLY_HEADER = "Content-Security-Policy-Report-Only";
export const REPORTING_ENDPOINTS_HEADER = "Reporting-Endpoints";

// Each of these governs inline script (elements or event-handler attributes), so any one can open the page to injected script.
const SCRIPT_DIRECTIVES = ["script-src", "script-src-elem", "script-src-attr"];
const FORBIDDEN_SCRIPT_SOURCES = ["'unsafe-inline'", "'unsafe-eval'"];
const REPORT_ONLY_ENABLED_VALUES = ["true", "1"];

export type LayerCspConfig = {
  directives: CspDirectives;
  reportEndpoint: string;
  reportOnly: boolean;
};

type RuntimeConfigShape = {
  csp: LayerCspConfig;
  public: Record<string, unknown>;
};

export interface CspHeaderOptions {
  nonce?: string;
  development: boolean;
}

function directiveEntries(directives: CspDirectives) {
  return Object.entries(directives).map(([name, sources]) => {
    if (
      !Array.isArray(sources) ||
      !sources.every((source) => typeof source === "string")
    ) {
      throw new TypeError(
        `runtimeConfig.csp.directives["${name}"] must be an array of strings.`,
      );
    }
    return [name, sources as readonly string[]] as const;
  });
}

/**
 * Throws when an app-supplied script directive allows `'unsafe-inline'` or
 * `'unsafe-eval'`. The message names the directive and the source, never a value
 * the app did not write.
 */
export function assertNoUnsafeScriptSources(
  directives: CspDirectives | undefined,
): void {
  const offenders = directiveEntries(directives ?? {})
    .filter(([name]) => SCRIPT_DIRECTIVES.includes(name.toLowerCase()))
    .flatMap(([name, sources]) =>
      sources
        .filter((source) =>
          FORBIDDEN_SCRIPT_SOURCES.includes(source.toLowerCase()),
        )
        .map((source) => `${name} allows ${source}`),
    );
  if (offenders.length === 0) {
    return;
  }
  throw new Error(
    `runtimeConfig.csp.directives must not allow 'unsafe-inline' or 'unsafe-eval' for scripts: ${offenders.join(", ")}. Scripts get a per-response nonce instead.`,
  );
}

function optionalString(
  record: unknown,
  ...path: string[]
): string | undefined {
  let current = record;
  for (const key of path) {
    if (typeof current !== "object" || current === null) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[key];
  }
  return typeof current === "string" && current !== "" ? current : undefined;
}

// A script-src-elem the layer does not set would replace script-src for script
// elements, dropping 'self' and the nonce, so an app's one starts from the
// merged script-src. (script-src-attr takes no nonce and is not inherited.)
function inheritedElementDirectives(
  base: CspDirectives,
  appDirectives: CspDirectives,
): CspDirectives {
  if (!appDirectives["script-src-elem"] || base["script-src-elem"]) {
    return {};
  }
  const scriptSources = mergeCspDirectives(base, {
    "script-src": appDirectives["script-src"] ?? [],
  })["script-src"];
  return scriptSources ? { "script-src-elem": scriptSources } : {};
}

/**
 * The response headers for the layer's policy: `nuxtPolicy` fed from the
 * runtime config, plus the app's `csp.directives` merged on top. A nonce adds
 * it to `script-src`; without one no inline script is allowed.
 */
export function buildCspHeaders(
  config: RuntimeConfigShape,
  options: CspHeaderOptions,
): Record<string, string> {
  // The runtime config can be overridden by the server environment after the build check ran.
  assertNoUnsafeScriptSources(config.csp?.directives);
  const base = nuxtPolicy({
    clerkPublishableKey: optionalString(
      config.public,
      "clerk",
      "publishableKey",
    ),
    sentryDsn: optionalString(config.public, "sentry", "dsn"),
    analytics:
      optionalString(config.public, "analytics", "measurementId") !== undefined,
    development: options.development,
    nonce: options.nonce,
  });
  const appDirectives = config.csp?.directives ?? {};
  const directives = mergeCspDirectives(
    base.directives,
    inheritedElementDirectives(base.directives, appDirectives),
    appDirectives,
  );
  const policy = buildContentSecurityPolicy(directives);
  const policyHeader = isReportOnlyEnabled(config.csp?.reportOnly)
    ? REPORT_ONLY_HEADER
    : CSP_HEADER;
  const reportEndpoint = config.csp?.reportEndpoint;
  if (!reportEndpoint) {
    return { [policyHeader]: policy };
  }
  const reporting = withReporting(policy, { endpoint: reportEndpoint });
  return {
    [policyHeader]: reporting.policy,
    [REPORTING_ENDPOINTS_HEADER]: reporting.reportingEndpoints,
  };
}

/**
 * Parses `csp.reportOnly`: the build-time `NUXT_CSP_REPORT_ONLY` string, or the
 * value Nitro writes over it at runtime, which parses "1" to a number. `true`,
 * `1`, and the strings "true"/"1" (any case, surrounding whitespace ignored)
 * enable report-only; anything else stays enforced.
 */
export function isReportOnlyEnabled(value: unknown): boolean {
  return REPORT_ONLY_ENABLED_VALUES.includes(
    String(value ?? "")
      .trim()
      .toLowerCase(),
  );
}

export function buildDefaultCspConfig(): LayerCspConfig {
  return { directives: {}, reportEndpoint: "", reportOnly: false };
}
