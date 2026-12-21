import { describe, expect, it, vi } from "vitest";
import {
  isPrivacySignalPresent,
  isPromptDue,
  isPromptOpen,
} from "../shared/lib/index.ts";
import {
  ALL_COOKIE_NAMES,
  ANALYTICS_AND_REPLAY,
  CONSENT_KEY,
  DENIED_RECORD,
  GRANTED_RECORD,
  LEFTOVER_COOKIES,
  MEASUREMENT_ID,
  NON_ANALYTICS_COOKIE_NAMES,
  createHarness,
  createState,
} from "./consent-helpers.ts";

const REPLAY_ONLY = {
  app: "fixture",
  services: { sessionReplay: true },
};
const ANALYTICS_ONLY = {
  app: "fixture",
  services: { analytics: { measurementId: MEASUREMENT_ID } },
};

describe("before the app has mounted", () => {
  it("reports no prompt and no privacy signal, whatever the visitor sent", () => {
    const state = createState();
    state.status.value = "signal";
    expect(isPromptDue(state, ANALYTICS_AND_REPLAY)).toBe(false);
    expect(isPrivacySignalPresent(state)).toBe(false);
    expect(isPromptOpen(state, ANALYTICS_AND_REPLAY)).toBe(false);
  });

  it("starts nothing until `start` is called", () => {
    const harness = createHarness({
      stored: { [CONSENT_KEY]: GRANTED_RECORD },
    });
    expect(harness.state.isHydrated.value).toBe(false);
    expect(harness.state.status.value).toBe("unset");
    expect(harness.loadAnalytics).not.toHaveBeenCalled();
    expect(harness.startReplay).not.toHaveBeenCalled();
  });
});

describe("start", () => {
  it("prompts a visitor who has not chosen, and loads nothing", () => {
    const harness = createHarness();
    harness.controller.start(harness.browser);
    expect(harness.state.isHydrated.value).toBe(true);
    expect(isPromptDue(harness.state, ANALYTICS_AND_REPLAY)).toBe(true);
    expect(isPromptOpen(harness.state, ANALYTICS_AND_REPLAY)).toBe(true);
    expect(harness.loadAnalytics).not.toHaveBeenCalled();
    expect(harness.startReplay).not.toHaveBeenCalled();
  });

  it("loads analytics and starts replay for a stored grant", () => {
    const harness = createHarness({
      stored: { [CONSENT_KEY]: GRANTED_RECORD },
    });
    harness.controller.start(harness.browser);
    expect(harness.state.status.value).toBe("granted");
    expect(harness.loadAnalytics).toHaveBeenCalledOnce();
    expect(harness.loadAnalytics).toHaveBeenCalledWith(
      MEASUREMENT_ID,
      expect.objectContaining({ window: harness.browser.window }),
    );
    expect(harness.startReplay).toHaveBeenCalledOnce();
    expect(isPromptDue(harness.state, ANALYTICS_AND_REPLAY)).toBe(false);
  });

  it("neither loads nor prompts for a stored denial", () => {
    const harness = createHarness({
      stored: {
        [CONSENT_KEY]: JSON.stringify({
          choice: "denied",
          expiresAt: Date.now() + 100_000,
        }),
      },
    });
    harness.controller.start(harness.browser);
    expect(harness.state.status.value).toBe("denied");
    expect(isPromptOpen(harness.state, ANALYTICS_AND_REPLAY)).toBe(false);
    expect(harness.loadAnalytics).not.toHaveBeenCalled();
    expect(harness.startReplay).not.toHaveBeenCalled();
  });

  it("does not load analytics when only replay is configured", () => {
    const harness = createHarness({
      settings: REPLAY_ONLY,
      stored: { [CONSENT_KEY]: GRANTED_RECORD },
    });
    harness.controller.start(harness.browser);
    expect(harness.loadAnalytics).not.toHaveBeenCalled();
    expect(harness.startReplay).toHaveBeenCalledOnce();
  });

  it("does not start replay when only analytics is configured", () => {
    const harness = createHarness({
      settings: ANALYTICS_ONLY,
      stored: { [CONSENT_KEY]: GRANTED_RECORD },
    });
    harness.controller.start(harness.browser);
    expect(harness.loadAnalytics).toHaveBeenCalledOnce();
    expect(harness.startReplay).not.toHaveBeenCalled();
  });

  it("hydrates, never prompts, and loads nothing when no service is configured", () => {
    const settings = { app: "", services: {} };
    const harness = createHarness({
      settings,
      stored: { [CONSENT_KEY]: GRANTED_RECORD },
    });
    harness.controller.start(harness.browser);
    expect(harness.state.isHydrated.value).toBe(true);
    expect(isPromptOpen(harness.state, settings)).toBe(false);
    expect(harness.loadAnalytics).not.toHaveBeenCalled();
    expect(harness.listenerCount()).toBe(0);
  });
});

describe("grant", () => {
  it("stores the grant, then loads analytics and starts replay", () => {
    const harness = createHarness();
    harness.controller.start(harness.browser);
    harness.controller.grant();
    expect(harness.state.status.value).toBe("granted");
    expect(harness.storage.entries.get(CONSENT_KEY)).toContain("granted");
    expect(harness.loadAnalytics).toHaveBeenCalledOnce();
    expect(harness.startReplay).toHaveBeenCalledOnce();
    expect(isPromptOpen(harness.state, ANALYTICS_AND_REPLAY)).toBe(false);
  });

  it("does not load analytics twice when granted again", () => {
    const harness = createHarness();
    harness.controller.start(harness.browser);
    harness.controller.grant();
    harness.controller.grant();
    expect(harness.loadAnalytics).toHaveBeenCalledOnce();
    expect(harness.startReplay).toHaveBeenCalledOnce();
  });

  it("does nothing before the app has started", () => {
    const harness = createHarness();
    harness.controller.grant();
    expect(harness.storage.entries.size).toBe(0);
    expect(harness.loadAnalytics).not.toHaveBeenCalled();
  });

  it("keeps working when the analytics loader or replay throws", async () => {
    const harness = createHarness();
    harness.loadAnalytics.mockImplementation(() => {
      throw new Error("script blocked");
    });
    harness.startReplay.mockRejectedValue(new Error("no client"));
    harness.controller.start(harness.browser);
    expect(() => harness.controller.grant()).not.toThrow();
    expect(harness.state.status.value).toBe("granted");
    await Promise.resolve();
    expect(harness.warn).toHaveBeenCalledWith(
      expect.stringContaining("Google Analytics"),
      expect.any(Error),
    );
    expect(harness.warn).toHaveBeenCalledWith(
      expect.stringContaining("session replay failed to start"),
      expect.any(Error),
    );
  });

  it("reports a replay that fails to stop, and still records the denial", async () => {
    const harness = createHarness();
    harness.stopReplay.mockRejectedValue(new Error("no replay"));
    harness.controller.start(harness.browser);
    harness.controller.grant();
    harness.controller.deny();
    await Promise.resolve();
    expect(harness.state.status.value).toBe("denied");
    expect(harness.warn).toHaveBeenCalledWith(
      expect.stringContaining("session replay failed to stop"),
      expect.any(Error),
    );
  });

  it("applies a grant and a denial even when storage refuses the write", () => {
    const harness = createHarness();
    harness.controller.start(harness.browser);
    harness.storage.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    expect(() => harness.controller.grant()).not.toThrow();
    expect(harness.state.status.value).toBe("granted");
    expect(harness.loadAnalytics).toHaveBeenCalledOnce();
    expect(() => harness.controller.deny()).not.toThrow();
    expect(harness.stopReplay).toHaveBeenCalledOnce();
  });
});

describe("deny", () => {
  it("stops replay and switches analytics off after a grant", () => {
    const harness = createHarness();
    harness.controller.start(harness.browser);
    harness.controller.grant();
    harness.controller.deny();
    expect(harness.state.status.value).toBe("denied");
    expect(harness.stopReplay).toHaveBeenCalledOnce();
    expect(harness.browserWindow[`ga-disable-${MEASUREMENT_ID}`]).toBe(true);
    expect(harness.storage.entries.get(CONSENT_KEY)).toContain("denied");
  });

  it("does not touch replay when nothing was granted", () => {
    const harness = createHarness();
    harness.controller.start(harness.browser);
    harness.controller.deny();
    expect(harness.state.status.value).toBe("denied");
    expect(harness.stopReplay).not.toHaveBeenCalled();
    expect(harness.loadAnalytics).not.toHaveBeenCalled();
  });

  it("closes a reopened prompt", () => {
    const harness = createHarness({
      stored: { [CONSENT_KEY]: GRANTED_RECORD },
    });
    harness.controller.start(harness.browser);
    harness.controller.reopen();
    expect(isPromptOpen(harness.state, ANALYTICS_AND_REPLAY)).toBe(true);
    harness.controller.deny();
    expect(isPromptOpen(harness.state, ANALYTICS_AND_REPLAY)).toBe(false);
  });
});

describe("reopen", () => {
  it("opens the prompt for a visitor who already chose, until they choose again", () => {
    const harness = createHarness({
      stored: { [CONSENT_KEY]: GRANTED_RECORD },
    });
    harness.controller.start(harness.browser);
    expect(isPromptOpen(harness.state, ANALYTICS_AND_REPLAY)).toBe(false);
    harness.controller.reopen();
    expect(isPromptOpen(harness.state, ANALYTICS_AND_REPLAY)).toBe(true);
    expect(isPromptDue(harness.state, ANALYTICS_AND_REPLAY)).toBe(false);
    harness.controller.grant();
    expect(isPromptOpen(harness.state, ANALYTICS_AND_REPLAY)).toBe(false);
  });
});

describe.each([
  ["Global Privacy Control", { globalPrivacyControl: true }],
  ["Do Not Track", { doNotTrack: "1" }],
])("a visitor sending %s", (_name, signal) => {
  it("reports the signal, never prompts, and loads nothing", () => {
    const harness = createHarness({ signal });
    harness.controller.start(harness.browser);
    expect(isPrivacySignalPresent(harness.state)).toBe(true);
    expect(isPromptDue(harness.state, ANALYTICS_AND_REPLAY)).toBe(false);
    expect(isPromptOpen(harness.state, ANALYTICS_AND_REPLAY)).toBe(false);
    expect(harness.loadAnalytics).not.toHaveBeenCalled();
    expect(harness.startReplay).not.toHaveBeenCalled();
  });

  it("ignores grant, deny, and reopen", () => {
    const harness = createHarness({ signal });
    harness.controller.start(harness.browser);
    harness.controller.reopen();
    harness.controller.grant();
    harness.controller.deny();
    expect(isPromptOpen(harness.state, ANALYTICS_AND_REPLAY)).toBe(false);
    expect(harness.state.status.value).toBe("signal");
    expect(harness.storage.entries.has(CONSENT_KEY)).toBe(false);
    expect(harness.loadAnalytics).not.toHaveBeenCalled();
  });

  it("clears _ga cookies on start for an earlier grant, keeps the grant, and loads nothing", () => {
    const harness = createHarness({
      signal,
      stored: { [CONSENT_KEY]: GRANTED_RECORD },
      cookies: LEFTOVER_COOKIES,
    });
    harness.controller.start(harness.browser);
    expect(harness.cookieNames()).toEqual(NON_ANALYTICS_COOKIE_NAMES);
    expect(harness.storage.entries.get(CONSENT_KEY)).toBe(GRANTED_RECORD);
    expect(harness.state.status.value).toBe("signal");
    expect(harness.loadAnalytics).not.toHaveBeenCalled();
    expect(harness.startReplay).not.toHaveBeenCalled();
  });

  it("clears _ga cookies for an expired grant without storing a denial", () => {
    const expired = JSON.stringify({
      choice: "granted",
      expiresAt: Date.now() - 1000,
    });
    const harness = createHarness({
      signal,
      stored: { [CONSENT_KEY]: expired },
      cookies: "_ga=1; other=3",
    });
    harness.controller.start(harness.browser);
    expect(harness.cookieNames()).toEqual(NON_ANALYTICS_COOKIE_NAMES);
    expect(harness.storage.entries.get(CONSENT_KEY)).toBe(expired);
  });

  it("honors the kept grant again once the signal is gone", () => {
    const first = createHarness({
      signal,
      stored: { [CONSENT_KEY]: GRANTED_RECORD },
    });
    first.controller.start(first.browser);
    const second = createHarness({
      stored: { [CONSENT_KEY]: first.storage.entries.get(CONSENT_KEY)! },
    });
    second.controller.start(second.browser);
    expect(second.state.status.value).toBe("granted");
    expect(second.loadAnalytics).toHaveBeenCalledOnce();
  });

  it("writes nothing to storage on start", () => {
    const harness = createHarness({
      signal,
      stored: { [CONSENT_KEY]: GRANTED_RECORD },
    });
    const write = vi.spyOn(harness.storage, "setItem");
    harness.controller.start(harness.browser);
    expect(write).not.toHaveBeenCalled();
  });
});

describe("a choice made in another tab", () => {
  it("starts what a grant there allows", () => {
    const harness = createHarness();
    harness.controller.start(harness.browser);
    harness.storage.setItem(CONSENT_KEY, GRANTED_RECORD);
    harness.fireStorage(CONSENT_KEY);
    expect(harness.state.status.value).toBe("granted");
    expect(harness.loadAnalytics).toHaveBeenCalledOnce();
    expect(harness.startReplay).toHaveBeenCalledOnce();
  });

  it("closes a prompt that is open here", () => {
    const harness = createHarness();
    harness.controller.start(harness.browser);
    harness.storage.setItem(CONSENT_KEY, GRANTED_RECORD);
    harness.fireStorage(CONSENT_KEY);
    expect(isPromptOpen(harness.state, ANALYTICS_AND_REPLAY)).toBe(false);
  });

  it("stops what a denial there withdraws", () => {
    const harness = createHarness({
      stored: { [CONSENT_KEY]: GRANTED_RECORD },
    });
    harness.controller.start(harness.browser);
    harness.storage.setItem(
      CONSENT_KEY,
      JSON.stringify({ choice: "denied", expiresAt: Date.now() + 100_000 }),
    );
    harness.fireStorage(CONSENT_KEY);
    expect(harness.state.status.value).toBe("denied");
    expect(harness.stopReplay).toHaveBeenCalledOnce();
    expect(harness.browserWindow[`ga-disable-${MEASUREMENT_ID}`]).toBe(true);
  });

  it("treats a cleared storage as no choice and stops what was running", () => {
    const harness = createHarness({
      stored: { [CONSENT_KEY]: GRANTED_RECORD },
    });
    harness.controller.start(harness.browser);
    harness.storage.removeItem(CONSENT_KEY);
    harness.fireStorage(null);
    expect(harness.state.status.value).toBe("unset");
    expect(harness.stopReplay).toHaveBeenCalledOnce();
  });

  it("ignores changes to other keys", () => {
    const harness = createHarness();
    harness.controller.start(harness.browser);
    harness.storage.setItem(CONSENT_KEY, GRANTED_RECORD);
    harness.fireStorage("fixture:theme");
    expect(harness.state.status.value).toBe("unset");
  });

  it("stops listening when the returned function is called", () => {
    const harness = createHarness();
    const stop = harness.controller.start(harness.browser);
    expect(harness.listenerCount()).toBe(1);
    stop();
    expect(harness.listenerCount()).toBe(0);
  });
});

describe("clearCookies", () => {
  it("removes leftover _ga cookies after a decline that never had a grant", () => {
    const harness = createHarness({ cookies: LEFTOVER_COOKIES });
    harness.controller.start(harness.browser);
    harness.controller.deny();
    expect(harness.cookieNames()).toEqual(ALL_COOKIE_NAMES);
    harness.controller.clearCookies();
    expect(harness.cookieNames()).toEqual(NON_ANALYTICS_COOKIE_NAMES);
    expect(harness.state.status.value).toBe("denied");
  });

  it("removes leftover cookies when a decline was stored on an earlier visit", () => {
    const harness = createHarness({
      cookies: LEFTOVER_COOKIES,
      stored: { [CONSENT_KEY]: DENIED_RECORD },
    });
    harness.controller.start(harness.browser);
    expect(harness.state.status.value).toBe("denied");
    harness.controller.clearCookies();
    expect(harness.cookieNames()).toEqual(NON_ANALYTICS_COOKIE_NAMES);
  });

  it("leaves leftover cookies alone when the app does not call it", () => {
    const harness = createHarness({ cookies: LEFTOVER_COOKIES });
    harness.controller.start(harness.browser);
    harness.controller.deny();
    expect(harness.cookieNames()).toEqual(ALL_COOKIE_NAMES);
  });

  it("does nothing before start, as on the server", () => {
    const harness = createHarness({ cookies: LEFTOVER_COOKIES });
    expect(() => harness.controller.clearCookies()).not.toThrow();
    expect(harness.cookieNames()).toEqual(ALL_COOKIE_NAMES);
  });

  it("keeps the cookies of a visitor who has granted", () => {
    const harness = createHarness({ cookies: LEFTOVER_COOKIES });
    harness.controller.start(harness.browser);
    harness.controller.grant();
    harness.controller.clearCookies();
    expect(harness.cookieNames()).toEqual(ALL_COOKIE_NAMES);
  });

  it("does nothing when no service is configured", () => {
    const harness = createHarness({
      cookies: LEFTOVER_COOKIES,
      settings: { app: "fixture", services: {} },
      stored: { [CONSENT_KEY]: DENIED_RECORD },
    });
    harness.controller.start(harness.browser);
    harness.controller.clearCookies();
    expect(harness.cookieNames()).toEqual(ALL_COOKIE_NAMES);
  });

  it("keeps the cookies when another tab grants", () => {
    const harness = createHarness({ cookies: LEFTOVER_COOKIES });
    harness.controller.start(harness.browser);
    harness.storage.setItem(CONSENT_KEY, GRANTED_RECORD);
    harness.fireStorage(CONSENT_KEY);
    harness.controller.clearCookies();
    expect(harness.state.status.value).toBe("granted");
    expect(harness.cookieNames()).toEqual(ALL_COOKIE_NAMES);
  });

  it("removes leftover cookies for a visitor sending a privacy signal", () => {
    const harness = createHarness({
      cookies: LEFTOVER_COOKIES,
      signal: { globalPrivacyControl: true },
    });
    harness.controller.start(harness.browser);
    expect(harness.cookieNames()).toEqual(ALL_COOKIE_NAMES);
    harness.controller.clearCookies();
    expect(harness.state.status.value).toBe("signal");
    expect(harness.cookieNames()).toEqual(NON_ANALYTICS_COOKIE_NAMES);
  });

  it("keeps the cookies when a grant is stored but its event has not arrived", () => {
    const harness = createHarness({ cookies: LEFTOVER_COOKIES });
    harness.controller.start(harness.browser);
    harness.storage.setItem(CONSENT_KEY, GRANTED_RECORD);
    harness.controller.clearCookies();
    expect(harness.state.status.value).toBe("unset");
    expect(harness.cookieNames()).toEqual(ALL_COOKIE_NAMES);
  });

  it("keeps the cookies before the visitor has chosen", () => {
    const harness = createHarness({ cookies: LEFTOVER_COOKIES });
    harness.controller.start(harness.browser);
    harness.controller.clearCookies();
    expect(harness.state.status.value).toBe("unset");
    expect(harness.cookieNames()).toEqual(ALL_COOKIE_NAMES);
  });

  it("removes the cookies when another tab's decline has not arrived yet", () => {
    const harness = createHarness({ cookies: LEFTOVER_COOKIES });
    harness.controller.start(harness.browser);
    harness.storage.setItem(CONSENT_KEY, DENIED_RECORD);
    harness.controller.clearCookies();
    expect(harness.state.status.value).toBe("unset");
    expect(harness.cookieNames()).toEqual(NON_ANALYTICS_COOKIE_NAMES);
  });
});
