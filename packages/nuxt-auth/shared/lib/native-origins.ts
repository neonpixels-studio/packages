// What a browser sends for an opaque origin, such as a sandboxed frame. Any
// site can produce it, so listing it never matches.
const OPAQUE_ORIGIN = "null";

/**
 * Whether a request's `Origin` is exactly one of the configured native app
 * origins. Anything but a list matches nothing, because a string would turn the
 * check into a substring match.
 */
export function isNativeOrigin(
  requestOrigin: string | undefined,
  nativeOrigins: unknown,
): boolean {
  if (!requestOrigin || requestOrigin === OPAQUE_ORIGIN) {
    return false;
  }
  return Array.isArray(nativeOrigins) && nativeOrigins.includes(requestOrigin);
}
