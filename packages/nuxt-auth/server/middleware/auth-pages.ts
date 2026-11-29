import { clerkMiddleware } from "@clerk/nuxt/server";
import { isApiPath, pathnameOf } from "../../shared/lib/bearer.ts";
import { shouldDeferClerk } from "../../shared/lib/clerk-deferral.ts";

type PageAuthenticator = ReturnType<typeof clerkMiddleware>;

// Gives pages Clerk's signed-in state for server rendering. It never runs for
// `/api`, which auth-api.ts authenticates by bearer token only. Built once on the
// first page request, because runtime config is not available at module load.
let authenticatePage: PageAuthenticator | undefined;

function pageAuthenticator(): PageAuthenticator {
  if (authenticatePage) {
    return authenticatePage;
  }
  const { authorizedParties } = useRuntimeConfig().auth;
  // An empty list keeps the no-argument call, so it behaves exactly as before.
  authenticatePage =
    authorizedParties.length > 0
      ? clerkMiddleware({ authorizedParties })
      : clerkMiddleware();
  return authenticatePage;
}

function queryOf(path: string): string {
  const withoutFragment = path.split("#", 1)[0] ?? "";
  const queryStart = withoutFragment.indexOf("?");
  return queryStart === -1 ? "" : withoutFragment.slice(queryStart + 1);
}

// Clerk is not installed on a deferred page, so nothing reads this state.
function isDeferredPage(event: { path: string }): boolean {
  const { deferredPaths } = useRuntimeConfig(event as never).public.auth;
  return shouldDeferClerk(
    pathnameOf(event.path),
    getHeader(event as never, "cookie") ?? "",
    deferredPaths,
    queryOf(event.path),
  );
}

export default defineEventHandler((event) => {
  if (isApiPath(event.path) || isDeferredPage(event)) {
    return;
  }
  // @clerk/nuxt bundles its own h3 types, so its event type is nominally
  // different from Nitro's although the runtime object is the same.
  return pageAuthenticator()(event as Parameters<PageAuthenticator>[0]);
});
