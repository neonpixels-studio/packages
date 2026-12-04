import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ENTRY = "@neon-pixels/nuxt-base/testing";

function stubNuxt(siteUrl: string) {
  const plugins: unknown[] = [];
  vi.stubGlobal("useRuntimeConfig", () => ({
    public: { siteUrl },
  }));
  vi.stubGlobal(
    "createError",
    (input: { statusCode: number; statusMessage: string }) =>
      Object.assign(new Error(input.statusMessage), input),
  );
  vi.stubGlobal("defineNitroPlugin", (plugin: unknown) => {
    plugins.push(plugin);
    return plugin;
  });
  return plugins;
}

describe("the ./testing entry", () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("exports useSiteUrl, which returns the validated origin", async () => {
    stubNuxt("https://example.com/");
    const { useSiteUrl } = await import(ENTRY);
    expect(useSiteUrl()).toBe("https://example.com");
  });

  it("exports the cspNonce plugin as the one defined with defineNitroPlugin", async () => {
    const plugins = stubNuxt("https://example.com");
    const { cspNonce } = await import(ENTRY);
    expect(plugins).toHaveLength(1);
    expect(cspNonce).toBe(plugins[0]);
    expect(typeof cspNonce).toBe("function");
  });

  it("imports with only defineNitroPlugin stubbed", async () => {
    expect(globalThis).not.toHaveProperty("useRuntimeConfig");
    expect(globalThis).not.toHaveProperty("createError");
    vi.stubGlobal("defineNitroPlugin", (plugin: unknown) => plugin);
    const entry = await import(ENTRY);
    expect(entry.useSiteUrl).toBeTypeOf("function");
    expect(entry.cspNonce).toBeTypeOf("function");
  });

  it("throws a 500 through the entry for an invalid siteUrl", async () => {
    stubNuxt("not-a-url");
    const { useSiteUrl } = await import(ENTRY);
    expect(() => useSiteUrl()).toThrow(
      expect.objectContaining({ statusCode: 500 }),
    );
  });
});
