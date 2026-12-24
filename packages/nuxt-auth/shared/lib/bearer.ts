const BEARER_PATTERN = /^Bearer +(\S+)\s*$/i;
const JWT_PATTERN = /^[^.\s]+\.[^.\s]+\.[^.\s]+$/;

/**
 * Returns the token of an `Authorization: Bearer <token>` header, or `null`
 * for a missing header, another scheme, an empty token, or two tokens. It
 * knows nothing about what kind of token it is.
 */
export function parseBearerToken(
  headerValue: string | null | undefined,
): string | null {
  if (!headerValue) {
    return null;
  }
  return BEARER_PATTERN.exec(headerValue)?.[1] ?? null;
}

/** Three non-empty dot-separated parts. It says nothing about validity. */
export function looksLikeJwt(token: string): boolean {
  return JWT_PATTERN.test(token);
}

const API_PATH = "/api";

/** The path of a request target, without its query string or fragment. */
export function pathnameOf(path: string): string {
  return path.split(/[?#]/, 1)[0] ?? "";
}

export type NormalizedRequestPath = {
  /** Percent-decoded once, repeated slashes collapsed, case kept. */
  pathname: string;
  /** Whether the request belongs to `/api`, judged on the normalized path. */
  isApi: boolean;
  /**
   * The spelling cannot be trusted to mean the same thing to the router: an
   * escape that does not decode, an encoded slash or backslash, or a dot
   * segment. Such a path is never exempted, and it is an API path when it
   * has an `api` segment anywhere.
   */
  isAmbiguous: boolean;
};

function decodeOnce(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

function collapseSlashes(pathname: string): string {
  return pathname.replace(/\/{2,}/g, "/");
}

const AMBIGUOUS_SEPARATOR = /%2f|%5c|\\/i;

function hasDotSegment(pathname: string): boolean {
  return splitSegments(pathname).some((segment) => /^\.{1,2}$/.test(segment));
}

function hasApiSegment(pathname: string): boolean {
  return splitSegments(pathname).some(
    (segment) => segment.toLowerCase() === "api",
  );
}

function splitSegments(pathname: string): string[] {
  return pathname.split(/[/\\]/);
}

function hasApiPrefix(pathname: string): boolean {
  const lowered = pathname.toLowerCase();
  return lowered === API_PATH || lowered.startsWith(`${API_PATH}/`);
}

/**
 * The one reading of a request path that the page middleware, the API
 * middleware, `isPublicApiPath`, and the webhook check all share, so they
 * cannot disagree. A path that fails to decode is treated as an API path, so
 * it gets the stricter handling; its `pathname` is then the raw one.
 */
export function normalizeRequestPath(path: string): NormalizedRequestPath {
  const raw = pathnameOf(path);
  const decoded = decodeOnce(raw);
  if (decoded === null) {
    return { pathname: collapseSlashes(raw), isApi: true, isAmbiguous: true };
  }
  const pathname = collapseSlashes(decoded);
  const isAmbiguous = AMBIGUOUS_SEPARATOR.test(raw) || hasDotSegment(pathname);
  return {
    pathname,
    isApi: hasApiPrefix(pathname) || (isAmbiguous && hasApiSegment(pathname)),
    isAmbiguous,
  };
}

/**
 * Stricter than `isApiPath`: the normalized path has to start at `/api`, so an
 * unclear spelling elsewhere does not count. For deciding what to send, where
 * `isApiPath` is for deciding what to guard.
 */
export function startsWithApiPath(path: string): boolean {
  const { pathname } = normalizeRequestPath(path);
  return hasApiPrefix(pathname) && !hasDotSegment(pathname);
}

/** `/api` itself counts, because Nitro serves `server/api/index.ts` there. */
export function isApiPath(path: string): boolean {
  return normalizeRequestPath(path).isApi;
}
