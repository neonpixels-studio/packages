import { computed, watch } from "vue";
import {
  isLoginPath,
  isLoginSubPath,
  RETURN_TO_QUERY_PARAM,
  getSafeReturnPath,
} from "../../shared/lib/return-path.ts";

const RETURN_PATH_STATE_KEY = "neon-pixels-auth-return-path";

function isFreshFlow(path: string, previousPath: string | undefined) {
  if (isLoginSubPath(path)) {
    return false;
  }
  // Clerk's "edit" and restart links send a visitor back to /login mid-flow
  // without return_to, which is not a new flow.
  const cameFromLaterStep =
    previousPath !== undefined && isLoginSubPath(previousPath);
  return !(isLoginPath(path) && cameFromLaterStep);
}

/**
 * The path to send the visitor to after sign-in. Clerk's router drops
 * `return_to` when it moves between sign-in steps (for example to
 * `/login/factor-one`), so the safe value is captured on the first step and
 * kept in Nuxt state for the rest of the flow. Opening the login page without
 * a valid `return_to`, or a page outside the login flow that calls this,
 * clears it. Call it from a component's `setup`, since it registers a
 * watcher. Returns `fallback` when there is no valid value, and never a value
 * `getSafeReturnPath` rejects.
 */
export function useReturnPath(fallback = "/") {
  const route = useRoute();
  const captured = useState<string | null>(RETURN_PATH_STATE_KEY, () => null);

  watch(
    () => [route.path, route.query[RETURN_TO_QUERY_PARAM]] as const,
    ([path, rawValue], previous) => {
      const safePath = getSafeReturnPath(
        Array.isArray(rawValue) ? rawValue[0] : rawValue,
      );
      if (safePath) {
        captured.value = safePath;
        return;
      }
      if (isFreshFlow(path, previous?.[0])) {
        captured.value = null;
      }
    },
    { immediate: true },
  );

  return computed(() => getSafeReturnPath(captured.value) ?? fallback);
}
