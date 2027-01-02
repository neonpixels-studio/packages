import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  flush: vi.fn(),
  captureException: vi.fn(),
  captureCheckIn: vi.fn(),
  getClient: vi.fn(),
}));
const dotenvxConfig = vi.hoisted(() => vi.fn());
vi.mock("@sentry/node", () => sentry);
vi.mock("@dotenvx/dotenvx", () => ({ default: { config: dotenvxConfig } }));

const CONTEXT = { deploy: { context: "production" } };
const REQUEST = new Request("https://example.invalid/");

beforeEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  calls.length = 0;
  vi.stubEnv("SENTRY_DSN", "https://public@example.invalid/1");
  dotenvxConfig.mockReset().mockImplementation(() => calls.push("env"));
  sentry.init.mockReset().mockImplementation(() => calls.push("init"));
  sentry.flush.mockReset().mockImplementation(async () => {
    calls.push("flush");
    return true;
  });
  sentry.captureException
    .mockReset()
    .mockImplementation(() => calls.push("capture"));
  sentry.captureCheckIn.mockReset().mockImplementation(() => {
    calls.push("check-in");
    return "id";
  });
  sentry.getClient
    .mockReset()
    .mockReturnValue({ getOptions: () => ({ dsn: "x" }) });
});

describe("scheduledFunction", () => {
  it("runs the steps in order and returns the job response", async () => {
    const { scheduledFunction } = await import("../src/index.ts");
    const beforeSend = vi.fn();
    const handler = scheduledFunction(
      {
        name: "nightly",
        environment: (deployContext) => `app-${deployContext}`,
        beforeSend,
      },
      async (jobArguments) => {
        calls.push("job");
        expect(jobArguments.deployContext).toBe("production");
        expect(jobArguments.request).toBe(REQUEST);
        return new Response("ok");
      },
    );
    const response = await handler(REQUEST, CONTEXT);
    expect(await response.text()).toBe("ok");
    expect(calls).toEqual(["env", "init", "job", "flush"]);
    expect(sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({ environment: "app-production", beforeSend }),
    );
  });

  it("passes a string release to Sentry", async () => {
    const { scheduledFunction } = await import("../src/index.ts");
    const handler = scheduledFunction(
      { name: "nightly", environment: () => "x", release: "abc123" },
      async () => new Response("ok"),
    );
    await handler(REQUEST, CONTEXT);
    expect(sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({ release: "abc123" }),
    );
  });

  it("calls a release function with the deploy context", async () => {
    const { scheduledFunction } = await import("../src/index.ts");
    const handler = scheduledFunction(
      {
        name: "nightly",
        environment: () => "x",
        release: (deployContext) => `sha-${deployContext}`,
      },
      async () => new Response("ok"),
    );
    await handler(REQUEST, CONTEXT);
    expect(sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({ release: "sha-production" }),
    );
  });

  it.each([
    ["no option", undefined],
    ["an empty string", ""],
    ["a function returning an empty string", () => ""],
    ["a function returning undefined", () => undefined],
  ])("passes no release key to Sentry.init for %s", async (_label, release) => {
    const { scheduledFunction } = await import("../src/index.ts");
    const handler = scheduledFunction(
      { name: "nightly", environment: () => "x", release },
      async () => new Response("ok"),
    );
    await handler(REQUEST, CONTEXT);
    expect(sentry.init.mock.calls[0]?.[0]).not.toHaveProperty("release");
  });

  it("passes beforeSendTransaction and maxValueLength to Sentry", async () => {
    const { scheduledFunction } = await import("../src/index.ts");
    const beforeSendTransaction = vi.fn();
    const handler = scheduledFunction(
      {
        name: "nightly",
        environment: () => "x",
        beforeSendTransaction,
        maxValueLength: 8192,
      },
      async () => new Response("ok"),
    );
    await handler(REQUEST, CONTEXT);
    expect(sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({ beforeSendTransaction, maxValueLength: 8192 }),
    );
  });

  it("passes beforeSendSpan and traceLifecycle to Sentry", async () => {
    const { scheduledFunction } = await import("../src/index.ts");
    const beforeSendSpan = vi.fn();
    const handler = scheduledFunction(
      {
        name: "nightly",
        environment: () => "x",
        beforeSendSpan,
        traceLifecycle: "static",
      },
      async () => new Response("ok"),
    );
    await handler(REQUEST, CONTEXT);
    expect(sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({ beforeSendSpan, traceLifecycle: "static" }),
    );
  });

  it("warns about the missing span scrubber through scheduledFunction", async () => {
    const logged = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const { scheduledFunction } = await import("../src/index.ts");
    const handler = scheduledFunction(
      {
        name: "nightly",
        environment: () => "x",
        beforeSend: vi.fn(),
        beforeSendTransaction: vi.fn(),
        tracesSampleRate: 0.1,
      },
      async () => new Response("ok"),
    );
    await handler(REQUEST, CONTEXT);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]?.[0]).toContain("beforeSendSpan");
  });

  it("captures, flushes, then rethrows when the job throws", async () => {
    const { scheduledFunction } = await import("../src/index.ts");
    const failure = new Error("boom");
    const handler = scheduledFunction(
      { name: "nightly", environment: () => "x" },
      async () => {
        calls.push("job");
        throw failure;
      },
    );
    await expect(handler(REQUEST, CONTEXT)).rejects.toBe(failure);
    expect(calls).toEqual(["env", "init", "job", "capture", "flush"]);
    expect(sentry.captureException).toHaveBeenCalledWith(failure, {
      tags: { function: "nightly" },
    });
  });

  it("wraps the job in the monitor when one is given", async () => {
    const { scheduledFunction } = await import("../src/index.ts");
    const handler = scheduledFunction(
      {
        name: "nightly",
        environment: () => "x",
        monitor: {
          slug: "nightly",
          schedule: "0 3 * * *",
          checkinMargin: 5,
          maxRuntime: 10,
        },
      },
      async () => {
        calls.push("job");
        return new Response("ok");
      },
    );
    await handler(REQUEST, CONTEXT);
    expect(calls).toEqual([
      "env",
      "init",
      "check-in",
      "job",
      "check-in",
      "flush",
    ]);
  });

  it("rethrows when the env cannot be loaded and never runs the job", async () => {
    const { scheduledFunction } = await import("../src/index.ts");
    dotenvxConfig.mockImplementation(() => {
      throw new Error("MISSING_PRIVATE_KEY");
    });
    const job = vi.fn();
    const handler = scheduledFunction(
      { name: "nightly", environment: () => "x" },
      job,
    );
    await expect(handler(REQUEST, CONTEXT)).rejects.toThrow(
      "MISSING_PRIVATE_KEY",
    );
    expect(job).not.toHaveBeenCalled();
    expect(sentry.init).not.toHaveBeenCalled();
  });

  it("closes the check-in as error, captures, flushes, then rethrows when a monitored job throws", async () => {
    const { scheduledFunction } = await import("../src/index.ts");
    const handler = scheduledFunction(
      {
        name: "nightly",
        environment: () => "x",
        monitor: {
          slug: "nightly",
          schedule: "0 3 * * *",
          checkinMargin: 5,
          maxRuntime: 10,
        },
      },
      async () => {
        calls.push("job");
        throw new Error("boom");
      },
    );
    await expect(handler(REQUEST, CONTEXT)).rejects.toThrow("boom");
    expect(calls).toEqual([
      "env",
      "init",
      "check-in",
      "job",
      "check-in",
      "capture",
      "flush",
    ]);
    expect(sentry.captureCheckIn.mock.calls[1]?.[0]).toMatchObject({
      status: "error",
    });
  });

  it("rethrows an invalid deploy context before any setup", async () => {
    sentry.getClient.mockReturnValue(undefined);
    const { scheduledFunction } = await import("../src/index.ts");
    const job = vi.fn();
    const handler = scheduledFunction(
      { name: "nightly", environment: () => "x" },
      job,
    );
    await expect(
      handler(REQUEST, { deploy: { context: "nope" } }),
    ).rejects.toThrow(/unknown deploy context/);
    expect(job).not.toHaveBeenCalled();
    expect(calls).toEqual(["capture"]);
  });

  it("loads env from a custom file mapping", async () => {
    const { scheduledFunction } = await import("../src/index.ts");
    const handler = scheduledFunction(
      {
        name: "nightly",
        environment: () => "x",
        env: { file: { production: ".env.live" } },
      },
      async () => new Response("ok"),
    );
    await handler(REQUEST, CONTEXT);
    expect(dotenvxConfig).toHaveBeenCalledWith({
      path: ".env.live",
      strict: true,
    });
  });

  it("skips env loading with env: false and still starts Sentry", async () => {
    const { scheduledFunction } = await import("../src/index.ts");
    const handler = scheduledFunction(
      { name: "nightly", environment: () => "x", env: false },
      async () => {
        calls.push("job");
        return new Response("ok");
      },
    );
    await handler(REQUEST, CONTEXT);
    expect(dotenvxConfig).not.toHaveBeenCalled();
    expect(calls).toEqual(["init", "job", "flush"]);
  });

  it("waits for an async loader before starting Sentry", async () => {
    const { scheduledFunction } = await import("../src/index.ts");
    let dsnAtInit: string | undefined;
    sentry.init.mockImplementation((options: { dsn?: string }) => {
      dsnAtInit = options.dsn;
      calls.push("init");
    });
    vi.stubEnv("SENTRY_DSN", "");
    const handler = scheduledFunction(
      {
        name: "nightly",
        environment: () => "x",
        env: {
          load: async () => {
            await new Promise((resolve) => setTimeout(resolve, 5));
            process.env.SENTRY_DSN = "https://public@example.invalid/2";
            calls.push("env");
          },
        },
      },
      async () => new Response("ok"),
    );
    await handler(REQUEST, CONTEXT);
    expect(calls).toEqual(["env", "init", "flush"]);
    expect(dsnAtInit).toBe("https://public@example.invalid/2");
  });

  it("rethrows a loader failure without starting Sentry or running the job", async () => {
    // A cold start has no Sentry client yet, so the capture reaches nothing.
    sentry.getClient.mockReturnValue(undefined);
    const { scheduledFunction } = await import("../src/index.ts");
    const job = vi.fn();
    const handler = scheduledFunction(
      {
        name: "nightly",
        environment: () => "x",
        env: {
          load: async () => {
            throw new Error("LOADER_FAILED");
          },
        },
      },
      job,
    );
    await expect(handler(REQUEST, CONTEXT)).rejects.toThrow("LOADER_FAILED");
    expect(job).not.toHaveBeenCalled();
    expect(sentry.init).not.toHaveBeenCalled();
    expect(calls).toEqual(["capture"]);
  });

  it("lets an async workload pass its deploy context through the context argument", async () => {
    const { scheduledFunction } = await import("../src/index.ts");
    const seen: string[] = [];
    const run = scheduledFunction(
      { name: "workload", environment: () => "x", env: false },
      async ({ deployContext }) => {
        seen.push(deployContext);
        return new Response("ok");
      },
    );
    // The workload event has no Netlify context, so the context travels in the event data.
    const eventData = { deployContext: "deploy-preview" };
    await run(new Request("https://workload.invalid/"), {
      deploy: { context: eventData.deployContext },
    });
    expect(seen).toEqual(["deploy-preview"]);
  });

  describe("a response from the job", () => {
    const monitor = {
      slug: "nightly",
      schedule: "0 3 * * *",
      checkinMargin: 5,
      maxRuntime: 10,
    };
    const returningNothing = async () => undefined as unknown as Response;

    async function runNightly(
      job: () => Promise<Response>,
      monitorOptions?: typeof monitor,
    ) {
      const logged = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const { scheduledFunction } = await import("../src/index.ts");
      const handler = scheduledFunction(
        { name: "nightly", environment: () => "x", monitor: monitorOptions },
        job,
      );
      return { response: await handler(REQUEST, CONTEXT), logged };
    }

    it.each([301, 404, 500])(
      "reports status %i once without a monitor and returns it unchanged",
      async (status) => {
        const returned = new Response("failed", { status });
        const { response, logged } = await runNightly(async () => returned);
        const message = `Scheduled function "nightly" returned status ${status}`;
        expect(response).toBe(returned);
        expect(response.bodyUsed).toBe(false);
        expect(sentry.captureException).toHaveBeenCalledTimes(1);
        expect(sentry.captureException).toHaveBeenCalledWith(
          expect.objectContaining({ message }),
          {
            tags: { function: "nightly" },
            fingerprint: [
              "scheduled-function-failed-response",
              "nightly",
              String(status),
            ],
          },
        );
        expect(logged.mock.calls).toEqual([[message]]);
        expect(calls).toEqual(["env", "init", "capture", "flush"]);
      },
    );

    it("returns the failed response when the capture throws", async () => {
      sentry.captureException.mockImplementation(() => {
        throw new Error("capture failed");
      });
      const returned = new Response("failed", { status: 500 });
      const { response } = await runNightly(async () => returned);
      expect(response).toBe(returned);
    });

    it("records only the error check-in for a failed monitored job", async () => {
      const returned = new Response("failed", { status: 500 });
      const { response, logged } = await runNightly(
        async () => returned,
        monitor,
      );
      expect(response).toBe(returned);
      expect(sentry.captureCheckIn).toHaveBeenCalledTimes(2);
      expect(sentry.captureCheckIn.mock.calls[1]?.[0]).toMatchObject({
        status: "error",
      });
      expect(sentry.captureException).not.toHaveBeenCalled();
      expect(logged).not.toHaveBeenCalled();
    });

    it.each([
      ["a 2xx response", async () => new Response(null, { status: 204 })],
      ["nothing", returningNothing],
    ])("reports nothing for %s without a monitor", async (_label, job) => {
      const { logged } = await runNightly(job);
      expect(sentry.captureException).not.toHaveBeenCalled();
      expect(logged).not.toHaveBeenCalled();
    });

    it.each([
      ["a 2xx response", async () => new Response("ok")],
      ["nothing", returningNothing],
    ])("records an ok check-in for %s with a monitor", async (_label, job) => {
      const { logged } = await runNightly(job, monitor);
      expect(sentry.captureCheckIn.mock.calls[1]?.[0]).toMatchObject({
        status: "ok",
      });
      expect(sentry.captureException).not.toHaveBeenCalled();
      expect(logged).not.toHaveBeenCalled();
    });
  });
});
