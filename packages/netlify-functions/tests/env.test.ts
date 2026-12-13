import { beforeEach, describe, expect, it, vi } from "vitest";

const config = vi.hoisted(() => vi.fn());
vi.mock("@dotenvx/dotenvx", () => ({ default: { config } }));

beforeEach(() => {
  config.mockReset();
  vi.resetModules();
});

describe("loadFunctionEnv", () => {
  it("decrypts .env.production in strict mode for production", async () => {
    const { loadFunctionEnv } = await import("../src/index.ts");
    await loadFunctionEnv("production");
    expect(config).toHaveBeenCalledWith({
      path: ".env.production",
      strict: true,
    });
  });

  it.each(["deploy-preview", "branch-deploy", "dev"] as const)(
    "decrypts .env.dev for %s",
    async (deployContext) => {
      const { loadFunctionEnv } = await import("../src/index.ts");
      await loadFunctionEnv(deployContext);
      expect(config).toHaveBeenCalledWith({ path: ".env.dev", strict: true });
    },
  );

  it("loads once per instance", async () => {
    const { loadFunctionEnv } = await import("../src/index.ts");
    await loadFunctionEnv("production");
    await loadFunctionEnv("dev");
    expect(config).toHaveBeenCalledTimes(1);
  });

  it("throws when decryption fails and retries on the next call", async () => {
    const { loadFunctionEnv } = await import("../src/index.ts");
    config.mockImplementationOnce(() => {
      throw new Error("MISSING_PRIVATE_KEY");
    });
    await expect(loadFunctionEnv("production")).rejects.toThrow(
      "MISSING_PRIVATE_KEY",
    );
    await loadFunctionEnv("production");
    expect(config).toHaveBeenCalledTimes(2);
  });

  it("decrypts the file mapped to the context and falls back for the rest", async () => {
    const { loadFunctionEnv } = await import("../src/index.ts");
    await loadFunctionEnv("dev", { file: { dev: ".env.local" } });
    expect(config).toHaveBeenCalledWith({ path: ".env.local", strict: true });
  });

  it("uses the default file for a context the mapping leaves out", async () => {
    const { loadFunctionEnv } = await import("../src/index.ts");
    await loadFunctionEnv("production", { file: { dev: ".env.local" } });
    expect(config).toHaveBeenCalledWith({
      path: ".env.production",
      strict: true,
    });
  });

  it("decrypts the file a function returns for the context", async () => {
    const { loadFunctionEnv } = await import("../src/index.ts");
    const file = vi.fn((deployContext: string) => `.env.${deployContext}`);
    await loadFunctionEnv("branch-deploy", { file });
    expect(file).toHaveBeenCalledWith("branch-deploy");
    expect(config).toHaveBeenCalledWith({
      path: ".env.branch-deploy",
      strict: true,
    });
  });

  it("runs a custom loader instead of dotenvx and awaits it", async () => {
    const { loadFunctionEnv } = await import("../src/index.ts");
    let finished = false;
    const load = vi.fn(async () => {
      await Promise.resolve();
      finished = true;
    });
    await loadFunctionEnv("production", { load });
    expect(load).toHaveBeenCalledWith("production");
    expect(finished).toBe(true);
    expect(config).not.toHaveBeenCalled();
  });

  it("rejects when a custom loader throws and retries on the next call", async () => {
    const { loadFunctionEnv } = await import("../src/index.ts");
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error("LOADER_FAILED"))
      .mockResolvedValueOnce(undefined);
    await expect(loadFunctionEnv("production", { load })).rejects.toThrow(
      "LOADER_FAILED",
    );
    await loadFunctionEnv("production", { load });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("never logs variable values", async () => {
    const logged = [
      vi.spyOn(console, "log").mockImplementation(() => undefined),
      vi.spyOn(console, "error").mockImplementation(() => undefined),
      vi.spyOn(console, "warn").mockImplementation(() => undefined),
    ];
    const { loadFunctionEnv } = await import("../src/index.ts");
    vi.stubEnv("PROBE_VALUE", "probe-value-1234");
    await loadFunctionEnv("production", {
      load: () => {
        process.env.PROBE_VALUE = "probe-value-1234";
      },
    });
    for (const spy of logged) {
      expect(spy).not.toHaveBeenCalled();
    }
  });
});
