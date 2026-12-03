import { nextTick, reactive } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Route = { path: string; query: Record<string, unknown> };

function stubNuxt(route: Route) {
  const state = new Map<string, { value: unknown }>();
  vi.stubGlobal("useRoute", () => route);
  vi.stubGlobal("useState", (key: string, init: () => unknown) => {
    if (!state.has(key)) {
      state.set(key, { value: init() });
    }
    return state.get(key);
  });
}

async function load(route: Route, fallback?: string) {
  stubNuxt(route);
  const { useReturnPath } = await import("../app/composables/useReturnPath.ts");
  return useReturnPath(fallback);
}

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useReturnPath", () => {
  it("captures a safe return_to on the first sign-in step", async () => {
    const route = reactive<Route>({
      path: "/login",
      query: { return_to: "/dashboard?tab=1" },
    });
    expect((await load(route)).value).toBe("/dashboard?tab=1");
  });

  it("keeps it after the route moves to a sub-path that drops the query", async () => {
    const route = reactive<Route>({
      path: "/login",
      query: { return_to: "/dashboard" },
    });
    const destination = await load(route);
    route.path = "/login/factor-one";
    route.query = {};
    await nextTick();
    expect(destination.value).toBe("/dashboard");
  });

  it("returns the default fallback when there is no return_to", async () => {
    expect((await load({ path: "/login", query: {} })).value).toBe("/");
  });

  it("returns a custom fallback when there is no return_to", async () => {
    expect((await load({ path: "/login", query: {} }, "/home")).value).toBe(
      "/home",
    );
  });

  it.each(["//evil.example", "https://evil.example", "/login", "dashboard"])(
    "rejects the unsafe value %s",
    async (unsafe) => {
      const route = { path: "/login", query: { return_to: unsafe } };
      expect((await load(route)).value).toBe("/");
    },
  );

  it("does not replace a captured path with an unsafe one on a later step", async () => {
    const route = reactive<Route>({
      path: "/login",
      query: { return_to: "/dashboard" },
    });
    const destination = await load(route);
    route.path = "/login/factor-one";
    route.query = { return_to: "//evil.example" };
    await nextTick();
    expect(destination.value).toBe("/dashboard");
  });

  it("clears the kept path when the login page opens without return_to", async () => {
    const route = reactive<Route>({
      path: "/login",
      query: { return_to: "/dashboard" },
    });
    const destination = await load(route);
    route.query = {};
    await nextTick();
    expect(destination.value).toBe("/");
  });

  it("uses the first value when return_to is repeated", async () => {
    const route = { path: "/login", query: { return_to: ["/a", "/b"] } };
    expect((await load(route)).value).toBe("/a");
  });

  it.each(["/login/", "/Login", "/LOGIN/", "/%6Cogin"])(
    "clears the kept path when the login page opens as %s without return_to",
    async (loginVariant) => {
      const route = reactive<Route>({
        path: "/login",
        query: { return_to: "/dashboard" },
      });
      const destination = await load(route);
      route.path = loginVariant;
      route.query = {};
      await nextTick();
      expect(destination.value).toBe("/");
    },
  );

  // Models a caller that stays mounted across routes, such as a layout.
  it("clears the kept path when the route leaves the login flow", async () => {
    const route = reactive<Route>({
      path: "/login",
      query: { return_to: "/dashboard" },
    });
    const destination = await load(route);
    route.path = "/somewhere-else";
    route.query = {};
    await nextTick();
    expect(destination.value).toBe("/");
  });

  it("starts a later flow on another page from the fallback", async () => {
    const route = reactive<Route>({
      path: "/login",
      query: { return_to: "/dashboard" },
    });
    await load(route);
    route.path = "/signup";
    route.query = {};
    const { useReturnPath } =
      await import("../app/composables/useReturnPath.ts");
    expect(useReturnPath().value).toBe("/");
  });

  it("replaces the kept path when a later step carries a new safe return_to", async () => {
    const route = reactive<Route>({
      path: "/login",
      query: { return_to: "/dashboard" },
    });
    const destination = await load(route);
    route.path = "/login/factor-one";
    route.query = { return_to: "/other" };
    await nextTick();
    expect(destination.value).toBe("/other");
  });

  it("returns the fallback when a sub-path opens with nothing kept", async () => {
    expect((await load({ path: "/login/factor-one", query: {} })).value).toBe(
      "/",
    );
  });

  it("keeps the path on an encoded login sub-path", async () => {
    const route = reactive<Route>({
      path: "/login",
      query: { return_to: "/dashboard" },
    });
    const destination = await load(route);
    route.path = "/%6Cogin/factor-one";
    route.query = {};
    await nextTick();
    expect(destination.value).toBe("/dashboard");
  });

  it("keeps the path when a sign-in step links back to /login without return_to", async () => {
    const route = reactive<Route>({
      path: "/login",
      query: { return_to: "/dashboard" },
    });
    const destination = await load(route);
    route.path = "/login/factor-one";
    route.query = {};
    await nextTick();
    route.path = "/login";
    await nextTick();
    expect(destination.value).toBe("/dashboard");
  });
});
