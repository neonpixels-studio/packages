import {
  type CspDirectives,
  NONE_SOURCE,
  SELF_SOURCE,
  UNSAFE_INLINE_SOURCE,
  buildContentSecurityPolicy,
  addNonce,
} from "./csp.ts";
import {
  clerkOriginFromPublishableKey,
  sentryOriginFromDsn,
} from "./origins.ts";
import { REPORTING_ENDPOINTS_HEADER, withReporting } from "./reporting.ts";

export interface NuxtReportOnlyPolicyOptions {
  clerkPublishableKey?: string;
  sentryDsn?: string;
  /** Allow Google Analytics (gtag.js and its collection endpoints). */
  analytics?: boolean;
  /** Where violation reports are sent. Adds `report-uri`, `report-to`, and a `Reporting-Endpoints` header. */
  reportEndpoint?: string;
}

export interface NuxtPolicyOptions extends NuxtReportOnlyPolicyOptions {
  /** A fresh base64 nonce for this response (see `generateCspNonce`). Without one, no inline script is allowed. */
  nonce?: string;
  /** Also allow what the Nuxt development server needs: `'unsafe-eval'` scripts, `ws:`/`wss:` connections, and `'self'` frames. */
  development?: boolean;
}

export interface NuxtPolicy {
  policy: string;
  /** The directives behind `policy`, nonce included. Pass them through `mergeCspDirectives` to add your own sources. */
  directives: CspDirectives;
  /** Ready to send: `Content-Security-Policy`, plus `Reporting-Endpoints` when an endpoint was given. */
  headers: Record<string, string>;
}

export interface NuxtReportOnlyPolicy {
  policy: string;
  /** Ready to send: `Content-Security-Policy-Report-Only`, plus `Reporting-Endpoints` when an endpoint was given. */
  headers: Record<string, string>;
}

const ENFORCED_HEADER = "Content-Security-Policy";
const REPORT_ONLY_HEADER = "Content-Security-Policy-Report-Only";
const CLERK_TELEMETRY_ORIGIN = "https://clerk-telemetry.com";
const CLERK_IMAGE_ORIGIN = "https://img.clerk.com";
// Clerk's bot protection loads a script and probes random hosts on varying
// ports, so connect-src is the one directive with a wildcard port. The sources
// follow https://clerk.com/docs/security/clerk-csp.
const CLERK_BOT_PROTECTION_ORIGIN = "https://*.protect.clerk.com";
const CLERK_BOT_PROTECTION_CONNECT_ORIGIN = `${CLERK_BOT_PROTECTION_ORIGIN}:*`;
const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
const UNSAFE_EVAL_SOURCE = "'unsafe-eval'";
const GOOGLE_TAG_MANAGER_ORIGIN = "https://www.googletagmanager.com";
// Google's CSP guide for Google Analytics lists https://*.google.com in
// connect-src for the collect endpoint (https://www.google.com/g/collect). Only
// the www host is allowed here, in connect-src alone. The guide pairs its
// regional google.<TLD> and doubleclick hosts with Ads-linked features, and
// lists img-src google.com hosts only for those, so they are left out.
// https://developers.google.com/tag-platform/security/guides/csp
const GOOGLE_COLLECT_ORIGIN = "https://www.google.com";
const GOOGLE_ANALYTICS_ORIGINS = [
  "https://www.google-analytics.com",
  "https://*.google-analytics.com",
  "https://*.analytics.google.com",
];

function present(sources: Array<string | undefined>): string[] {
  return sources.filter((source): source is string => Boolean(source));
}

// The origins both presets allow, so the two cannot drift apart. Each preset
// adds its own sources on top.
function sharedSources(options: NuxtReportOnlyPolicyOptions) {
  const clerkOrigin = clerkOriginFromPublishableKey(
    options.clerkPublishableKey,
  );
  const sentryOrigin = sentryOriginFromDsn(options.sentryDsn);
  const analytics = options.analytics ?? false;
  return {
    clerk: present([clerkOrigin]),
    sentry: present([sentryOrigin]),
    analyticsScripts: analytics ? [GOOGLE_TAG_MANAGER_ORIGIN] : [],
    analyticsImages: analytics
      ? [GOOGLE_TAG_MANAGER_ORIGIN, ...GOOGLE_ANALYTICS_ORIGINS]
      : [],
    analyticsConnections: analytics
      ? [
          GOOGLE_TAG_MANAGER_ORIGIN,
          ...GOOGLE_ANALYTICS_ORIGINS,
          GOOGLE_COLLECT_ORIGIN,
        ]
      : [],
  };
}

function nuxtDirectives(options: NuxtReportOnlyPolicyOptions): CspDirectives {
  const shared = sharedSources(options);
  return {
    "default-src": [SELF_SOURCE],
    "base-uri": [SELF_SOURCE],
    "object-src": [NONE_SOURCE],
    "frame-ancestors": [NONE_SOURCE],
    "form-action": [SELF_SOURCE],
    // Nuxt renders its hydration payload as an inline script, so a policy
    // without nonces or hashes needs 'unsafe-inline' for it.
    "script-src": [
      SELF_SOURCE,
      UNSAFE_INLINE_SOURCE,
      "blob:",
      ...shared.clerk,
      CLERK_BOT_PROTECTION_ORIGIN,
      TURNSTILE_ORIGIN,
      ...shared.analyticsScripts,
    ],
    "style-src": [SELF_SOURCE, UNSAFE_INLINE_SOURCE],
    "img-src": [
      SELF_SOURCE,
      "data:",
      "blob:",
      CLERK_IMAGE_ORIGIN,
      ...shared.analyticsImages,
    ],
    "font-src": [SELF_SOURCE, "data:"],
    "connect-src": [
      SELF_SOURCE,
      ...shared.clerk,
      ...shared.sentry,
      CLERK_TELEMETRY_ORIGIN,
      CLERK_BOT_PROTECTION_CONNECT_ORIGIN,
      ...shared.analyticsConnections,
    ],
    "worker-src": [SELF_SOURCE, "blob:"],
    "frame-src": [SELF_SOURCE, TURNSTILE_ORIGIN, CLERK_BOT_PROTECTION_ORIGIN],
    "manifest-src": [SELF_SOURCE],
  };
}

// Sources only the Nuxt dev server needs.
function devOnly(development: boolean, sources: string[]): string[] {
  return development ? sources : [];
}

function enforcedDirectives(options: NuxtPolicyOptions): CspDirectives {
  const shared = sharedSources(options);
  const development = options.development ?? false;
  return {
    "default-src": [SELF_SOURCE],
    "base-uri": [SELF_SOURCE],
    "object-src": [NONE_SOURCE],
    "frame-ancestors": [NONE_SOURCE],
    "form-action": [SELF_SOURCE],
    // The nonce is added by addNonce; there is no
    // 'unsafe-inline' here.
    "script-src": [
      SELF_SOURCE,
      ...devOnly(development, [UNSAFE_EVAL_SOURCE]),
      ...shared.clerk,
      CLERK_BOT_PROTECTION_ORIGIN,
      TURNSTILE_ORIGIN,
      ...shared.analyticsScripts,
    ],
    "style-src": [SELF_SOURCE, UNSAFE_INLINE_SOURCE],
    "img-src": [
      SELF_SOURCE,
      "data:",
      "blob:",
      CLERK_IMAGE_ORIGIN,
      ...shared.analyticsImages,
    ],
    "font-src": [SELF_SOURCE, "data:"],
    "connect-src": [
      SELF_SOURCE,
      ...shared.clerk,
      CLERK_TELEMETRY_ORIGIN,
      CLERK_BOT_PROTECTION_CONNECT_ORIGIN,
      ...shared.sentry,
      ...shared.analyticsConnections,
      ...devOnly(development, ["ws:", "wss:"]),
    ],
    "worker-src": [SELF_SOURCE, "blob:"],
    "frame-src": [
      ...devOnly(development, [SELF_SOURCE]),
      TURNSTILE_ORIGIN,
      CLERK_BOT_PROTECTION_ORIGIN,
    ],
  };
}

function withHeaders(
  policy: string,
  headerName: string,
  reportEndpoint: string | undefined,
): Pick<NuxtPolicy, "policy" | "headers"> {
  if (!reportEndpoint) {
    return { policy, headers: { [headerName]: policy } };
  }
  const reporting = withReporting(policy, { endpoint: reportEndpoint });
  return {
    policy: reporting.policy,
    headers: {
      [headerName]: reporting.policy,
      [REPORTING_ENDPOINTS_HEADER]: reporting.reportingEndpoints,
    },
  };
}

/**
 * A report-only policy for a Nuxt app using Clerk, Sentry, and Google Analytics.
 * Whether to enforce it is the app's choice.
 */
export function nuxtReportOnlyPolicy(
  options: NuxtReportOnlyPolicyOptions = {},
): NuxtReportOnlyPolicy {
  const policy = buildContentSecurityPolicy(nuxtDirectives(options));
  return withHeaders(policy, REPORT_ONLY_HEADER, options.reportEndpoint);
}

/**
 * An enforced policy for a Nuxt app using Clerk, Sentry, and Google Analytics.
 * Inline scripts need the response's nonce (no `'unsafe-inline'`); without a
 * `nonce` none is allowed, which is the policy for responses that are not
 * rendered pages. Throws a `TypeError` for a nonce that is not base64.
 */
export function nuxtPolicy(options: NuxtPolicyOptions = {}): NuxtPolicy {
  const base = enforcedDirectives(options);
  const directives =
    options.nonce === undefined ? base : addNonce(base, options.nonce);
  const policy = buildContentSecurityPolicy(directives);
  return {
    directives,
    ...withHeaders(policy, ENFORCED_HEADER, options.reportEndpoint),
  };
}
