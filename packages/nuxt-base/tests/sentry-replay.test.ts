import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => ({
  getClient: vi.fn(),
  getReplay: vi.fn(),
  addIntegration: vi.fn(),
  replayIntegration: vi.fn(),
}));

vi.mock("@sentry/nuxt", () => sentry);

import {
  startSentryReplay,
  stopSentryReplay,
} from "../app/utils/sentry-replay.ts";

function fakeReplay(replayId: string | undefined) {
  return {
    getReplayId: vi.fn(() => replayId),
    start: vi.fn(),
    startBuffering: vi.fn(),
    stop: vi.fn(),
  };
}

function enableSentry(dsn = "https://fixture@example.invalid/1") {
  sentry.getClient.mockReturnValue({
    getOptions: () => ({
      dsn,
      replaysSessionSampleRate: 0.1,
      replaysOnErrorSampleRate: 1,
    }),
  });
}

function resetSentryMocks() {
  vi.resetAllMocks();
  vi.stubGlobal("useRuntimeConfig", () => ({
    public: { sentry: { scrubPatterns: ["acct-[0-9]{6}"] } },
  }));
  sentry.replayIntegration.mockImplementation((options: object) => ({
    name: "Replay",
    options,
  }));
}

describe("startSentryReplay", () => {
  beforeEach(resetSentryMocks);

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("warns and does nothing when there is no client", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    sentry.getClient.mockReturnValue(undefined);
    await startSentryReplay();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(sentry.addIntegration).not.toHaveBeenCalled();
  });

  it("does nothing when the DSN is empty", async () => {
    enableSentry("");
    await startSentryReplay();
    expect(sentry.replayIntegration).not.toHaveBeenCalled();
    expect(sentry.addIntegration).not.toHaveBeenCalled();
  });

  it("adds the integration with the recording scrubber and masking on", async () => {
    enableSentry();
    sentry.getReplay.mockReturnValue(undefined);
    await startSentryReplay();
    expect(sentry.replayIntegration).toHaveBeenCalledWith({
      maskAllText: true,
      maskAllInputs: true,
      blockAllMedia: true,
      beforeAddRecordingEvent: expect.any(Function),
    });
    expect(sentry.addIntegration).toHaveBeenCalledTimes(1);
  });

  it("scrubs recording events with the configured patterns", async () => {
    enableSentry();
    sentry.getReplay.mockReturnValue(undefined);
    await startSentryReplay();
    const { beforeAddRecordingEvent } =
      sentry.replayIntegration.mock.calls[0]![0];
    const result = beforeAddRecordingEvent({ data: { text: "acct-123456" } });
    expect(JSON.stringify(result)).not.toContain("acct-123456");
  });

  it("adds the integration once when called twice at the same time", async () => {
    enableSentry();
    let added = false;
    sentry.getReplay.mockImplementation(() =>
      added ? fakeReplay("abc") : undefined,
    );
    sentry.addIntegration.mockImplementation(() => {
      added = true;
    });
    await Promise.all([startSentryReplay(), startSentryReplay()]);
    expect(sentry.addIntegration).toHaveBeenCalledTimes(1);
  });

  it("does not restart a replay that is already recording", async () => {
    enableSentry();
    const replay = fakeReplay("abc");
    sentry.getReplay.mockReturnValue(replay);
    await startSentryReplay();
    expect(replay.start).not.toHaveBeenCalled();
    expect(replay.startBuffering).not.toHaveBeenCalled();
    expect(sentry.addIntegration).not.toHaveBeenCalled();
  });

  it("restarts a sampled-in stopped replay without adding a second integration", async () => {
    enableSentry();
    vi.spyOn(Math, "random").mockReturnValue(0);
    const replay = fakeReplay(undefined);
    sentry.getReplay.mockReturnValue(replay);
    await startSentryReplay();
    expect(replay.start).toHaveBeenCalledTimes(1);
    expect(sentry.addIntegration).not.toHaveBeenCalled();
  });

  it("buffers for error replays when the restart is sampled out", async () => {
    enableSentry();
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    const replay = fakeReplay(undefined);
    sentry.getReplay.mockReturnValue(replay);
    await startSentryReplay();
    expect(replay.start).not.toHaveBeenCalled();
    expect(replay.startBuffering).toHaveBeenCalledTimes(1);
  });

  it("warns instead of rejecting when the SDK throws, and keeps working", async () => {
    enableSentry();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    sentry.getReplay.mockReturnValue(undefined);
    sentry.addIntegration.mockImplementationOnce(() => {
      throw new Error("sdk failure");
    });
    await expect(startSentryReplay()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    await startSentryReplay();
    expect(sentry.addIntegration).toHaveBeenCalledTimes(2);
  });
});

describe("stopSentryReplay", () => {
  beforeEach(resetSentryMocks);

  it("is safe when Replay never started", async () => {
    enableSentry();
    sentry.getReplay.mockReturnValue(undefined);
    await expect(stopSentryReplay()).resolves.toBeUndefined();
  });

  it("stops a running replay", async () => {
    enableSentry();
    const replay = fakeReplay("abc");
    sentry.getReplay.mockReturnValue(replay);
    await stopSentryReplay();
    expect(replay.stop).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the DSN is empty", async () => {
    enableSentry("");
    const replay = fakeReplay("abc");
    sentry.getReplay.mockReturnValue(replay);
    await stopSentryReplay();
    expect(replay.stop).not.toHaveBeenCalled();
  });

  it("runs a stop that follows a start after the start finishes", async () => {
    enableSentry();
    const order: string[] = [];
    const replay = fakeReplay("abc");
    replay.stop.mockImplementation(() => order.push("stop"));
    let added = false;
    sentry.getReplay.mockImplementation(() => (added ? replay : undefined));
    sentry.addIntegration.mockImplementation(() => {
      added = true;
      order.push("start");
    });
    await Promise.all([startSentryReplay(), stopSentryReplay()]);
    expect(order).toEqual(["start", "stop"]);
  });
});

describe("URL rule", () => {
  type ReplayModule = typeof import("../app/utils/sentry-replay.ts");
  type Replay = ReturnType<typeof fakeReplay> & {
    getRecordingMode: ReturnType<typeof vi.fn>;
  };

  let windowEvents: EventTarget;
  let location: { search: string; hash: string };
  let afterEachHooks: Array<() => void>;
  let replayModule: ReplayModule;
  let replay: Replay | undefined;
  let mode: "session" | "buffer" | undefined;

  function navigate(search: string, hash: string, type?: string) {
    location.search = search;
    location.hash = hash;
    if (type) {
      windowEvents.dispatchEvent(new Event(type));
      return;
    }
    afterEachHooks.forEach((hook) => hook());
  }

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  // The integration appears once addIntegration runs, like the real SDK.
  function wireReplay() {
    replay = undefined;
    sentry.getReplay.mockImplementation(() => replay);
    sentry.addIntegration.mockImplementation(() => {
      const created = fakeReplay("abc") as Replay;
      created.getRecordingMode = vi.fn(() => mode);
      created.getReplayId.mockImplementation(() => (mode ? "abc" : undefined));
      created.start.mockImplementation(() => (mode = "session"));
      created.startBuffering.mockImplementation(() => (mode = "buffer"));
      created.stop.mockImplementation(() => {
        mode = undefined;
      });
      replay = created;
    });
  }

  beforeEach(async () => {
    resetSentryMocks();
    vi.resetModules();
    windowEvents = new EventTarget();
    location = { search: "", hash: "" };
    afterEachHooks = [];
    mode = "session";
    vi.stubGlobal("window", {
      location,
      addEventListener: windowEvents.addEventListener.bind(windowEvents),
    });
    vi.stubGlobal("useRouter", () => ({
      afterEach: (hook: () => void) => afterEachHooks.push(hook),
    }));
    enableSentry();
    wireReplay();
    replayModule = await import("../app/utils/sentry-replay.ts");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("adds the integration on a clean URL", async () => {
    await replayModule.startSentryReplay();
    expect(sentry.addIntegration).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a query string", "?code=one-time", ""],
    ["only a fragment", "", "#access_token=one-time"],
  ])(
    "adds nothing on a URL with %s, then starts on the first clean URL",
    async (_label, search, hash) => {
      navigate(search, hash);
      await replayModule.startSentryReplay();
      expect(sentry.addIntegration).not.toHaveBeenCalled();
      navigate("", "");
      await settle();
      expect(sentry.addIntegration).toHaveBeenCalledTimes(1);
    },
  );

  it("stops on a router navigation to a query string and resumes on a clean URL", async () => {
    await replayModule.startSentryReplay();
    navigate("?code=one-time", "");
    await settle();
    expect(replay!.stop).toHaveBeenCalledTimes(1);
    navigate("", "");
    await settle();
    expect(replay!.start).toHaveBeenCalledTimes(1);
    expect(sentry.addIntegration).toHaveBeenCalledTimes(1);
  });

  it("stops on a hash change outside the router", async () => {
    await replayModule.startSentryReplay();
    navigate("", "#section", "hashchange");
    await settle();
    expect(replay!.stop).toHaveBeenCalledTimes(1);
  });

  it("stops and resumes on back and forward", async () => {
    await replayModule.startSentryReplay();
    navigate("?code=one-time", "", "popstate");
    await settle();
    expect(replay!.stop).toHaveBeenCalledTimes(1);
    navigate("", "", "popstate");
    await settle();
    expect(replay!.start).toHaveBeenCalledTimes(1);
  });

  it("never starts after stopSentryReplay", async () => {
    navigate("?code=one-time", "");
    await replayModule.startSentryReplay();
    await replayModule.stopSentryReplay();
    navigate("?a=1", "");
    await settle();
    navigate("", "");
    await settle();
    expect(sentry.addIntegration).not.toHaveBeenCalled();
  });

  it("does not start a running replay again after stopSentryReplay", async () => {
    await replayModule.startSentryReplay();
    await replayModule.stopSentryReplay();
    navigate("?code=one-time", "");
    await settle();
    navigate("", "");
    await settle();
    expect(replay!.start).not.toHaveBeenCalled();
    expect(replay!.startBuffering).not.toHaveBeenCalled();
  });

  it("rolls once for a start on a tokened URL after the integration exists, then reuses it", async () => {
    await replayModule.startSentryReplay();
    await replayModule.stopSentryReplay();
    navigate("?code=one-time", "");
    await replayModule.startSentryReplay();
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    navigate("", "");
    await settle();
    expect(random).toHaveBeenCalledTimes(1);
    expect(replay!.start).toHaveBeenCalledTimes(1);
    navigate("?code=two", "");
    await settle();
    navigate("", "");
    await settle();
    expect(random).toHaveBeenCalledTimes(1);
    expect(replay!.start).toHaveBeenCalledTimes(2);
  });

  it("rolls fresh for a start queued behind a pause from the previous session", async () => {
    await replayModule.startSentryReplay();
    navigate("?code=one-time", "");
    void replayModule.stopSentryReplay();
    void replayModule.startSentryReplay();
    await settle();
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    navigate("", "");
    await settle();
    expect(random).toHaveBeenCalledTimes(1);
  });

  it("does not roll the session sample rate on a URL resume", async () => {
    await replayModule.startSentryReplay();
    const random = vi.spyOn(Math, "random");
    navigate("?code=one-time", "");
    await settle();
    navigate("", "");
    await settle();
    expect(random).not.toHaveBeenCalled();
    expect(replay!.start).toHaveBeenCalledTimes(1);
  });

  it("resumes a buffering session by buffering", async () => {
    mode = "buffer";
    await replayModule.startSentryReplay();
    const random = vi.spyOn(Math, "random");
    navigate("?code=one-time", "");
    await settle();
    navigate("", "");
    await settle();
    expect(random).not.toHaveBeenCalled();
    expect(replay!.startBuffering).toHaveBeenCalledTimes(1);
    expect(replay!.start).not.toHaveBeenCalled();
  });

  it("does not resume a session that was sampled out", async () => {
    mode = undefined;
    await replayModule.startSentryReplay();
    navigate("?code=one-time", "");
    await settle();
    navigate("", "");
    await settle();
    expect(replay!.start).not.toHaveBeenCalled();
    expect(replay!.startBuffering).not.toHaveBeenCalled();
  });

  it("leaves a quick pause then resume in a running state", async () => {
    await replayModule.startSentryReplay();
    navigate("?code=one-time", "");
    navigate("", "");
    await settle();
    expect(replay!.stop).not.toHaveBeenCalled();
    expect(replay!.start).not.toHaveBeenCalled();
  });

  it("adds the integration once across start, stop, and start", async () => {
    await replayModule.startSentryReplay();
    await replayModule.stopSentryReplay();
    await replayModule.startSentryReplay();
    expect(sentry.addIntegration).toHaveBeenCalledTimes(1);
  });

  it("listens for nothing and does not throw with an empty DSN", async () => {
    enableSentry("");
    const addListener = vi.fn();
    vi.stubGlobal("window", { location, addEventListener: addListener });
    const useRouter = vi.fn();
    vi.stubGlobal("useRouter", useRouter);
    await expect(replayModule.startSentryReplay()).resolves.toBeUndefined();
    expect(addListener).not.toHaveBeenCalled();
    expect(useRouter).not.toHaveBeenCalled();
  });
});
