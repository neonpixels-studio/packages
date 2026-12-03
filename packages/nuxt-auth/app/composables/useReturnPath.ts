import { computed, watch } from "vue";
import {
  LOGIN_PATH,
  isLoginPath,
  RETURN_TO_QUERY_PARAM,
  getSafeReturnPath,
} from "../../shared/lib/return-path.ts";

const RETURN_PATH_STATE_KEY = "neon-pixels-auth-return-path";

function isLoginSubPath(path: string): boolean {
  return path.toLowerCase().startsWith(`${LOGIN_PATH}/`);
}

/**
 * The path to send the visitor to after sign-in. Clerk's router drops
 * `return_to` when it moves between sign-in steps (for example to
 * `/login/factor-one`), so the safe value is captured on the first step and
 * kept in Nuxt state for the rest of the flow. Opening the login page itself
 * without a valid `return_to`, or any page outside the login flow, clears it. Returns
 * `fallback` when there is no valid value, and never a value
 * `getSafeReturnPath` rejects.
 */
export function useReturnPath(fallback = "/") {
  const route = useRoute();
  const captured = useState<string | null>(RETURN_PATH_STATE_KEY, () => null);

  watch(
    () => [route.path, route.query[RETURN_TO_QUERY_PARAM]] as const,
    ([path, rawValue]) => {
      const safePath = getSafeReturnPath(
        Array.isArray(rawValue) ? rawValue[0] : rawValue,
      );
      if (safePath) {
        captured.value = safePath;
        return;
      }
      if (isLoginPath(path) || !isLoginSubPath(path)) {
        captured.value = null;
      }
    },
    { immediate: true },
  );

  return computed(() => getSafeReturnPath(captured.value) ?? fallback);
}
