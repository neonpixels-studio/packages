const SETTING_NAME = "runtimeConfig.public.auth.apiOrigin";
const ALLOWED_PROTOCOLS = ["http:", "https:"];
const WILDCARD = "*";

function isWebOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      ALLOWED_PROTOCOLS.includes(url.protocol) &&
      url.origin === value &&
      !url.hostname.includes(WILDCARD)
    );
  } catch {
    return false;
  }
}

/**
 * The configured API origin, or `undefined` when the setting is unset. Anything
 * that is not exactly one `http` or `https` origin throws, so a mistake shows
 * at once instead of as requests that silently carry no token.
 */
export function resolveApiOrigin(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  if (typeof value !== "string" || !isWebOrigin(value)) {
    throw new Error(
      `@neon-pixels/nuxt-auth: ${SETTING_NAME} must be one origin such as "https://api.example.com" (lowercase, with no path, trailing slash, wildcard, or default port), but is ${JSON.stringify(value)}.`,
    );
  }
  return value;
}
