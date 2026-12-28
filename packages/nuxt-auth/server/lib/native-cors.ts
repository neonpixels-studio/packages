import { isNativeOrigin } from "../../shared/lib/native-origins.ts";
import type { H3Event } from "h3";

const PREFLIGHT_METHOD = "OPTIONS";
const PREFLIGHT_STATUS = 204;
const WILDCARD_ORIGIN = "*";
// Two hours, the longest a Chromium webview keeps a preflight. Others cap it lower.
const PREFLIGHT_MAX_AGE_SECONDS = "7200";
const PREFLIGHT_VARY =
  "Access-Control-Request-Method, Access-Control-Request-Headers";

// A listed `*` must never be echoed, because it would open the API to every origin.
function nativeRequestOrigin(event: H3Event): string | undefined {
  const origin = getHeader(event, "origin");
  const { nativeOrigins } = useRuntimeConfig(event).auth;
  if (origin === WILDCARD_ORIGIN || !isNativeOrigin(origin, nativeOrigins)) {
    return undefined;
  }
  return origin;
}

// A max age the app already set on the path, such as by a route rule, wins.
function setPreflightMaxAge(event: H3Event): void {
  if (getResponseHeader(event, "access-control-max-age") !== undefined) {
    return;
  }
  setResponseHeader(event, "access-control-max-age", PREFLIGHT_MAX_AGE_SECONDS);
}

// The browser names the method and headers it wants to send. A listed origin
// may send any of them, because the real request is still authenticated.
function answerPreflight(event: H3Event, requestedMethod: string): void {
  setResponseHeader(event, "access-control-allow-methods", requestedMethod);
  const requestedHeaders = getHeader(event, "access-control-request-headers");
  if (requestedHeaders) {
    setResponseHeader(event, "access-control-allow-headers", requestedHeaders);
  }
  setPreflightMaxAge(event);
  appendResponseHeader(event, "vary", PREFLIGHT_VARY);
  sendNoContent(event, PREFLIGHT_STATUS);
}

/**
 * Sets the CORS headers for a request from a listed native app origin and
 * answers its preflight. Returns `true` when it has answered, so nothing else
 * may handle the request. Any other request is left untouched. The headers go
 * on before the request is handled, so error responses carry them too.
 */
export function applyNativeCors(event: H3Event): boolean {
  const origin = nativeRequestOrigin(event);
  if (!origin) {
    return false;
  }
  setResponseHeader(event, "access-control-allow-origin", origin);
  appendResponseHeader(event, "vary", "Origin");
  const requestedMethod = getHeader(event, "access-control-request-method");
  if (event.method !== PREFLIGHT_METHOD || !requestedMethod) {
    return false;
  }
  answerPreflight(event, requestedMethod);
  return true;
}
