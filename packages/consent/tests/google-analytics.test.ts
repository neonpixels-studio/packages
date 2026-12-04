import { describe, expect, it } from "vitest";
import {
  createConsent,
  disableGoogleAnalytics,
  loadGoogleAnalytics,
  trackGoogleAnalyticsEvent,
} from "../src/index.ts";
import { createMemoryStorage, stubPrivacySignal } from "../src/testing.ts";
import { createFakeWindow } from "./fakes.ts";

function createFakeBrowser() {
  const appended: { async: boolean; src: string }[] = [];
  return {
    appended,
    document: {
      createElement: () => ({ async: false, src: "" }),
      head: {
        appendChild: (node: unknown) => {
          appended.push(node as { async: boolean; src: string });
        },
      },
    },
    window: {} as Record<string, unknown> & { dataLayer?: unknown[] },
  };
}

describe("loadGoogleAnalytics", () => {
  it("injects the tag once however often it is called", () => {
    const browser = createFakeBrowser();
    loadGoogleAnalytics("G-TEST", browser);
    loadGoogleAnalytics("G-TEST", browser);
    loadGoogleAnalytics("G-TEST", browser);
    expect(browser.appended).toHaveLength(1);
    expect(browser.appended[0]).toEqual({
      async: true,
      src: "https://www.googletagmanager.com/gtag/js?id=G-TEST",
    });
    expect(browser.window.dataLayer).toHaveLength(2);
  });

  it("turns Google signals and ad personalization off and sends no consent commands", () => {
    const browser = createFakeBrowser();
    loadGoogleAnalytics("G-TEST", browser);
    const commands = (browser.window.dataLayer as ArrayLike<unknown>[]).map(
      (command) => Array.from(command),
    );
    expect(commands[0]![0]).toBe("js");
    expect(commands[1]).toEqual([
      "config",
      "G-TEST",
      { allow_google_signals: false, allow_ad_personalization_signals: false },
    ]);
    expect(commands.some((command) => command[0] === "consent")).toBe(false);
  });

  it("keeps an existing dataLayer", () => {
    const browser = createFakeBrowser();
    browser.window.dataLayer = ["existing"];
    loadGoogleAnalytics("G-TEST", browser);
    expect(browser.window.dataLayer[0]).toBe("existing");
    expect(browser.window.dataLayer).toHaveLength(3);
  });

  it("configures a second measurement id without a second tag", () => {
    const browser = createFakeBrowser();
    loadGoogleAnalytics("G-A", browser);
    loadGoogleAnalytics("G-B", browser);
    loadGoogleAnalytics("G-B", browser);
    expect(browser.appended).toHaveLength(1);
    const configs = (browser.window.dataLayer as ArrayLike<unknown>[])
      .map((command) => Array.from(command))
      .filter((command) => command[0] === "config")
      .map((command) => command[1]);
    expect(configs).toEqual(["G-A", "G-B"]);
  });

  it("retries after an injection that threw", () => {
    const browser = createFakeBrowser();
    let shouldThrow = true;
    const failing = {
      ...browser,
      document: {
        ...browser.document,
        createElement: () => {
          if (shouldThrow) {
            throw new Error("blocked");
          }
          return { async: false, src: "" };
        },
      },
    };
    expect(() => loadGoogleAnalytics("G-TEST", failing)).toThrow("blocked");
    shouldThrow = false;
    loadGoogleAnalytics("G-TEST", failing);
    expect(browser.appended).toHaveLength(1);
    expect(browser.window.dataLayer).toHaveLength(2);
  });

  it("injects separately for separate windows", () => {
    const first = createFakeBrowser();
    const second = createFakeBrowser();
    loadGoogleAnalytics("G-TEST", first);
    loadGoogleAnalytics("G-TEST", second);
    expect(first.appended).toHaveLength(1);
    expect(second.appended).toHaveLength(1);
  });

  it("re-enables a tag that deny() switched off, without a second tag", () => {
    const browser = createFakeBrowser();
    loadGoogleAnalytics("G-TEST", browser);
    browser.window["ga-disable-G-TEST"] = true;
    loadGoogleAnalytics("G-TEST", browser);
    expect(browser.window["ga-disable-G-TEST"]).toBe(false);
    expect(browser.appended).toHaveLength(1);
  });
});

describe("trackGoogleAnalyticsEvent", () => {
  function queued(browser: ReturnType<typeof createFakeBrowser>) {
    return (browser.window.dataLayer ?? []) as unknown[];
  }

  it("queues an event as an arguments object, not an array", () => {
    const browser = createFakeBrowser();
    loadGoogleAnalytics("G-TEST", browser);
    trackGoogleAnalyticsEvent(browser.window, "sign_up", { method: "email" });
    const entry = queued(browser).at(-1) as ArrayLike<unknown>;
    expect(Array.isArray(entry)).toBe(false);
    expect(Object.prototype.toString.call(entry)).toBe("[object Arguments]");
    expect(Array.from(entry)).toEqual([
      "event",
      "sign_up",
      { method: "email" },
    ]);
  });

  it("omits params when none are given", () => {
    const browser = createFakeBrowser();
    loadGoogleAnalytics("G-TEST", browser);
    trackGoogleAnalyticsEvent(browser.window, "page_ready");
    expect(Array.from(queued(browser).at(-1) as ArrayLike<unknown>)).toEqual([
      "event",
      "page_ready",
    ]);
  });

  it("does nothing on a window loadGoogleAnalytics has not configured", () => {
    const browser = createFakeBrowser();
    trackGoogleAnalyticsEvent(browser.window, "sign_up");
    expect(browser.window.dataLayer).toBeUndefined();
    browser.window.dataLayer = [];
    trackGoogleAnalyticsEvent(browser.window, "sign_up");
    expect(browser.window.dataLayer).toHaveLength(0);
  });

  it("does nothing after deny(), and resumes after a later load", () => {
    const browser = createFakeBrowser();
    const fakeWindow = {
      ...createFakeWindow(),
      dataLayer: undefined,
    } as unknown as typeof browser.window & ReturnType<typeof createFakeWindow>;
    const consent = createConsent({
      app: "demo",
      services: { analytics: { measurementId: "G-TEST" } },
      storage: createMemoryStorage(),
      navigator: stubPrivacySignal(),
      window: fakeWindow,
    });
    loadGoogleAnalytics("G-TEST", {
      document: browser.document,
      window: fakeWindow,
    });
    consent.deny();
    const before = fakeWindow.dataLayer!.length;
    trackGoogleAnalyticsEvent(fakeWindow, "sign_up");
    expect(fakeWindow.dataLayer).toHaveLength(before);
    loadGoogleAnalytics("G-TEST", {
      document: browser.document,
      window: fakeWindow,
    });
    const afterReload = fakeWindow.dataLayer!.length;
    trackGoogleAnalyticsEvent(fakeWindow, "sign_up");
    expect(fakeWindow.dataLayer).toHaveLength(afterReload + 1);
    expect(
      Array.from(fakeWindow.dataLayer!.at(-1) as ArrayLike<unknown>),
    ).toEqual(["event", "sign_up"]);
  });

  it("does nothing while any configured measurement id is disabled", () => {
    const browser = createFakeBrowser();
    loadGoogleAnalytics("G-A", browser);
    loadGoogleAnalytics("G-B", browser);
    browser.window["ga-disable-G-A"] = true;
    const before = queued(browser).length;
    trackGoogleAnalyticsEvent(browser.window, "sign_up");
    expect(queued(browser)).toHaveLength(before);
    browser.window["ga-disable-G-A"] = false;
    trackGoogleAnalyticsEvent(browser.window, "sign_up");
    expect(queued(browser)).toHaveLength(before + 1);
  });

  it("never throws", () => {
    const browser = createFakeBrowser();
    loadGoogleAnalytics("G-TEST", browser);
    Object.defineProperty(browser.window, "dataLayer", {
      get() {
        throw new Error("blocked");
      },
    });
    expect(() => trackGoogleAnalyticsEvent(browser.window, "x")).not.toThrow();
  });
});

describe("disableGoogleAnalytics", () => {
  it("sets the disable flag without writing cookies", () => {
    const window = createFakeWindow();
    const target = window as unknown as Record<string, unknown>;
    disableGoogleAnalytics(window as never, "G-TEST000000");
    expect(target["ga-disable-G-TEST000000"]).toBe(true);
    expect(window.writes).toEqual([]);
  });

  it("records no consent choice", () => {
    const storage = createMemoryStorage();
    const window = createFakeWindow();
    const consent = createConsent({
      app: "demo",
      services: { analytics: { measurementId: "G-TEST000000" } },
      storage,
      navigator: stubPrivacySignal(),
      window: window as never,
    });
    disableGoogleAnalytics(window as never, "G-TEST000000");
    expect(storage.entries.size).toBe(0);
    expect(consent.status).toBe("unset");
  });

  it("disables only the given id", () => {
    const browser = createFakeBrowser();
    loadGoogleAnalytics("G-TEST000000", browser);
    loadGoogleAnalytics("G-OTHER00000", browser);
    disableGoogleAnalytics(browser.window as never, "G-TEST000000");
    expect(browser.window["ga-disable-G-TEST000000"]).toBe(true);
    expect(browser.window["ga-disable-G-OTHER00000"]).not.toBe(true);
  });

  it("stops events once every id is disabled", () => {
    const browser = createFakeBrowser();
    loadGoogleAnalytics("G-TEST000000", browser);
    disableGoogleAnalytics(browser.window as never, "G-TEST000000");
    const lengthBeforeEvent = browser.window.dataLayer!.length;
    trackGoogleAnalyticsEvent(browser.window, "x");
    expect(browser.window.dataLayer).toHaveLength(lengthBeforeEvent);
  });
});
