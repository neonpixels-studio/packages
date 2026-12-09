import { FORBIDDEN_ENDPOINT_PATTERN } from "./reporting.ts";

const HOSTNAME_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const PUBLISHABLE_KEY_PATTERN = /^pk_(?:test|live)_([A-Za-z0-9+/_-]+={0,2})$/;

// Accepts the URL-safe alphabet and missing padding, and uses no Node globals so it
// runs in edge runtimes. Returns undefined for input that is not valid base64.
function decodeBase64(encoded: string): string | undefined {
  try {
    const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder().decode(
      Uint8Array.from(binary, (character) => character.charCodeAt(0)),
    );
  } catch {
    return undefined;
  }
}

/**
 * Derives the Clerk Frontend API origin from a publishable key (`pk_<env>_` plus
 * the base64 of the host and a trailing `$`). Returns undefined for a missing
 * or malformed key.
 */
export function clerkOriginFromPublishableKey(
  publishableKey: string | null | undefined,
): string | undefined {
  const encoded = PUBLISHABLE_KEY_PATTERN.exec(publishableKey ?? "")?.[1];
  if (!encoded) {
    return undefined;
  }
  const decoded = decodeBase64(encoded);
  if (!decoded?.endsWith("$")) {
    return undefined;
  }
  const host = decoded.slice(0, -1);
  return HOSTNAME_PATTERN.test(host) ? `https://${host}` : undefined;
}

/**
 * Derives the ingest origin from a Sentry DSN. Returns undefined for a missing
 * or malformed value, or one that is not https.
 */
export function sentryOriginFromDsn(
  dsn: string | null | undefined,
): string | undefined {
  if (!dsn) {
    return undefined;
  }
  try {
    const url = new URL(dsn);
    return url.protocol === "https:" ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

const PROJECT_ID_PATTERN = /^\d+$/;
const INVALID_DSN_MESSAGE =
  "Sentry DSN must be an https URL with a public key, a numeric project id, and no separators or quotes in its path";

function invalidDsn(): TypeError {
  return new TypeError(INVALID_DSN_MESSAGE);
}

function decodeUserinfo(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw invalidDsn();
  }
}

interface ParsedSentryDsn {
  origin: string;
  pathPrefix: string;
  projectId: string;
  publicKey: string;
}

function parseSentryDsn(dsn: string): ParsedSentryDsn {
  let url: URL;
  try {
    url = new URL(dsn);
  } catch {
    throw invalidDsn();
  }
  const segments = url.pathname.split("/").filter(Boolean);
  const projectId = segments.pop();
  if (
    url.protocol !== "https:" ||
    !url.username ||
    !projectId ||
    !PROJECT_ID_PATTERN.test(projectId)
  ) {
    throw invalidDsn();
  }
  const pathPrefix = segments.map((segment) => `/${segment}`).join("");
  return {
    origin: url.origin,
    pathPrefix,
    projectId,
    publicKey: decodeUserinfo(url.username),
  };
}

export interface SentryReportEndpointOptions {
  /** Sentry environment name, sent as `sentry_environment`. */
  environment?: string;
}

/**
 * Builds Sentry's Content-Security-Policy report endpoint from a DSN:
 * `https://<host>[/<prefix>]/api/<project id>/security/?sentry_key=<public key>`,
 * plus `&sentry_environment=<name>` when `options.environment` is set. Returns
 * undefined for an empty or missing DSN. Throws a `TypeError` (whose message
 * never contains the DSN) for a DSN that is set but not https, has no public
 * key, has no numeric project id, or has a path containing `;`, `,`, `\`, quotes, or whitespace.
 */
export function sentryReportEndpointFromDsn(
  dsn: string | null | undefined,
  options: SentryReportEndpointOptions = {},
): string | undefined {
  if (!dsn) {
    return undefined;
  }
  const { origin, pathPrefix, projectId, publicKey } = parseSentryDsn(dsn);
  const query = new URLSearchParams({ sentry_key: publicKey });
  if (options.environment) {
    query.set("sentry_environment", options.environment);
  }
  const endpoint = `${origin}${pathPrefix}/api/${projectId}/security/?${query.toString()}`;
  // writeHeadersFile rejects these characters; fail here without echoing the DSN.
  if (FORBIDDEN_ENDPOINT_PATTERN.test(endpoint)) {
    throw invalidDsn();
  }
  return endpoint;
}
