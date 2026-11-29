const SESSION_COOKIE = "__session";
const CLIENT_UAT_COOKIE = "__client_uat";
// Clerk writes "0" to `__client_uat` once the visitor is signed out.
const SIGNED_OUT_CLIENT_UAT = "0";
// Clerk names its handshake and development-browser parameters with this prefix.
const CLERK_QUERY_PREFIX = "__clerk";
// Clerk suffixes its cookie names per instance (`__session_abc123`).
const INSTANCE_SUFFIX = /^_[^=;\s]+$/;

function stripTrailingSlash(path: string): string {
  if (path.length > 1 && path.endsWith("/")) {
    return path.slice(0, -1);
  }
  return path;
}

function isClerkCookie(name: string, base: string): boolean {
  if (name === base) {
    return true;
  }
  return name.startsWith(base) && INSTANCE_SUFFIX.test(name.slice(base.length));
}

function parseCookies(cookieHeader: string): [name: string, value: string][] {
  return cookieHeader.split(";").flatMap((part) => {
    const separator = part.indexOf("=");
    if (separator === -1) {
      return [];
    }
    const name = part.slice(0, separator).trim();
    return [[name, part.slice(separator + 1).trim()]];
  });
}

/**
 * Whether the request carries a Clerk session: a `__session` cookie, or a
 * `__client_uat` cookie whose value is not `0`. An empty value is no session.
 */
export function hasClerkSessionCookie(cookieHeader: string): boolean {
  return parseCookies(cookieHeader).some(([name, value]) => {
    if (value === "") {
      return false;
    }
    if (isClerkCookie(name, SESSION_COOKIE)) {
      return true;
    }
    return (
      isClerkCookie(name, CLIENT_UAT_COOKIE) && value !== SIGNED_OUT_CLIENT_UAT
    );
  });
}

export function isDeferredPath(
  path: string,
  deferredPaths: readonly string[],
): boolean {
  const normalizedPath = stripTrailingSlash(path);
  return deferredPaths.some(
    (deferredPath) => stripTrailingSlash(deferredPath) === normalizedPath,
  );
}

/**
 * Whether the query string has a parameter whose name starts with `__clerk`
 * (`__clerk_handshake`, `__clerk_db_jwt`, and the rest), after decoding names
 * the way Clerk reads them. Clerk adds these to complete a handshake or sync a
 * development browser. Only names count, never values.
 */
export function hasClerkQueryParameter(search: string): boolean {
  return [...new URLSearchParams(search).keys()].some((name) =>
    name.startsWith(CLERK_QUERY_PREFIX),
  );
}

/**
 * The query string of a request path or full path, with its leading `?` and
 * without any fragment, or an empty string. The same shape as `location.search`.
 */
export function queryOf(path: string): string {
  const withoutFragment = path.split("#", 1)[0] ?? "";
  const queryStart = withoutFragment.indexOf("?");
  return queryStart === -1 ? "" : withoutFragment.slice(queryStart);
}

/**
 * Clerk is skipped only for a path the app lists, a visitor with no Clerk
 * session, and a URL with no Clerk query parameter: a request mid-handshake
 * usually has no session cookie yet but needs Clerk to finish. It is a pure
 * function of the path, the Cookie header, and the query string, so the server
 * and the first client render always agree.
 */
export function shouldDeferClerk(
  path: string,
  cookieHeader: string,
  deferredPaths: readonly string[],
  search = "",
): boolean {
  return (
    isDeferredPath(path, deferredPaths) &&
    !hasClerkSessionCookie(cookieHeader) &&
    !hasClerkQueryParameter(search)
  );
}

/**
 * Where a navigation must load as a full document, or `null` to stay in the
 * app. Leaving a deferred page does, and so does reaching a listed page with a
 * Clerk query parameter, so the destination starts with Clerk installed.
 * The absolute URL keeps a "//host" path on the site.
 */
export function reloadTargetFor(
  destination: { path: string; fullPath: string },
  origin: string,
  deferredPaths: readonly string[],
): string | null {
  const staysDeferred =
    isDeferredPath(destination.path, deferredPaths) &&
    !hasClerkQueryParameter(queryOf(destination.fullPath));
  if (staysDeferred) {
    return null;
  }
  return `${origin}${destination.fullPath}`;
}
