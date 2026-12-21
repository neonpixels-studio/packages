// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import UiConsentBanner from "../app/components/UiConsentBanner.vue";
import UiCookieSettingsLink from "../app/components/UiCookieSettingsLink.vue";
import { useConsent } from "../app/composables/useConsent.ts";
import {
  ANALYTICS_AND_REPLAY,
  CONSENT_APP,
  MEASUREMENT_ID,
} from "./consent-helpers.ts";
import {
  installConsent,
  mountComponent,
  settle,
  type Mounted,
} from "./ui-helpers.ts";
import type { ConsentSettings } from "../shared/lib/index.ts";

const ANALYTICS_ONLY: ConsentSettings = {
  app: CONSENT_APP,
  services: { analytics: { measurementId: MEASUREMENT_ID } },
};
const REPLAY_ONLY: ConsentSettings = {
  app: CONSENT_APP,
  services: { sessionReplay: true },
};
const NO_SERVICES: ConsentSettings = { app: CONSENT_APP, services: {} };

let mounted: Mounted | undefined;

function readComponentSource(name: string): string {
  return readFileSync(
    join(import.meta.dirname, "..", "app", "components", `${name}.vue`),
    "utf8",
  );
}

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

function mountBanner(props: Record<string, unknown> = {}, slots = {}) {
  mounted = mountComponent(UiConsentBanner, props, slots);
  return mounted.container;
}

async function startBrowser(harness: ReturnType<typeof installConsent>) {
  harness.controller.start(harness.browser);
  await settle();
}

describe("UiConsentBanner", () => {
  it("renders nothing until the app has hydrated", async () => {
    const harness = installConsent();
    const container = mountBanner();
    expect(container.querySelector("section")).toBeNull();
    await startBrowser(harness);
    expect(container.querySelector("section")).not.toBeNull();
  });

  it("renders nothing when no service is configured", async () => {
    const harness = installConsent({ settings: NO_SERVICES });
    const container = mountBanner();
    await startBrowser(harness);
    harness.state.isReopened.value = true;
    await settle();
    expect(container.querySelector("section")).toBeNull();
  });

  it("renders nothing once a choice is stored", async () => {
    const harness = installConsent({
      stored: { "fixture:analytics-consent": "x" },
    });
    const container = mountBanner();
    harness.state.isHydrated.value = true;
    harness.state.status.value = "granted";
    await settle();
    expect(container.querySelector("section")).toBeNull();
  });

  it.each([
    ["analytics alone", ANALYTICS_ONLY, /analytics/, /session replay/],
    ["session replay alone", REPLAY_ONLY, /session replay/, /analytics/],
  ])(
    "names only the configured service: %s",
    async (_name, settings, present, absent) => {
      const harness = installConsent({ settings });
      const container = mountBanner();
      await startBrowser(harness);
      const text = container.textContent ?? "";
      expect(text).toMatch(present);
      expect(text).not.toMatch(absent);
      expect(text).toMatch(/off unless you allow/);
    },
  );

  it("names both services and says both are off unless allowed", async () => {
    const harness = installConsent({ settings: ANALYTICS_AND_REPLAY });
    const container = mountBanner();
    await startBrowser(harness);
    const text = container.textContent ?? "";
    expect(text).toMatch(/analytics/);
    expect(text).toMatch(/session replay/);
    expect(text).toMatch(/Both are off unless you allow them/);
  });

  it("links to the privacy page only when asked", async () => {
    const harness = installConsent();
    const container = mountBanner({ privacyHref: "/privacy" });
    await startBrowser(harness);
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/privacy");
    mounted?.unmount();
    const without = mountBanner();
    await startBrowser(harness);
    expect(without.querySelector("section")).not.toBeNull();
    expect(without.querySelector("a")).toBeNull();
  });

  it("lets the default slot replace the text and hands it the services", async () => {
    const harness = installConsent({ settings: ANALYTICS_AND_REPLAY });
    const seen: unknown[] = [];
    const container = mountBanner(
      {},
      {
        default: (slotProps: Record<string, unknown>) => {
          seen.push(slotProps.services);
          return "Custom words";
        },
      },
    );
    await startBrowser(harness);
    expect(container.textContent).toContain("Custom words");
    expect(container.textContent).not.toContain("This site would like");
    expect(seen.at(-1)).toEqual(["analytics", "sessionReplay"]);
  });

  it("has two equal buttons, decline and allow, with neither preferred", async () => {
    const harness = installConsent();
    const container = mountBanner();
    await startBrowser(harness);
    const [decline, allow] = Array.from(container.querySelectorAll("button"));
    expect(decline?.textContent).toContain("Decline");
    expect(allow?.textContent).toContain("Allow");
    expect(decline?.className).toBe(allow?.className);
  });

  it("denies and grants through the buttons", async () => {
    const harness = installConsent();
    const container = mountBanner();
    await startBrowser(harness);
    const [decline] = Array.from(container.querySelectorAll("button"));
    decline?.click();
    await settle();
    expect(harness.state.status.value).toBe("denied");
    expect(container.querySelector("section")).toBeNull();
    harness.controller.reopen();
    await settle();
    (container.querySelectorAll("button")[1] as HTMLElement).click();
    await settle();
    expect(harness.state.status.value).toBe("granted");
  });

  it("is a region labelled by its heading", async () => {
    const harness = installConsent();
    const container = mountBanner();
    await startBrowser(harness);
    const region = container.querySelector("section") as HTMLElement;
    const labelledBy = region.getAttribute("aria-labelledby") ?? "";
    expect(
      container.querySelector(`#${CSS.escape(labelledBy)}`)?.textContent,
    ).not.toBe("");
  });

  it("does not take focus when it first appears on page load", async () => {
    const harness = installConsent();
    const container = mountBanner();
    await startBrowser(harness);
    const region = container.querySelector("section") as HTMLElement;
    expect(document.activeElement).not.toBe(region);
  });

  it("takes focus when opened through reopen()", async () => {
    const harness = installConsent({
      stored: {},
    });
    const container = mountBanner();
    await startBrowser(harness);
    harness.controller.deny();
    await settle();
    expect(container.querySelector("section")).toBeNull();
    harness.controller.reopen();
    await settle();
    const region = container.querySelector("section") as HTMLElement;
    expect(document.activeElement).toBe(region);
  });

  it("gives focus back to where it was when a choice closes a reopened banner", async () => {
    const harness = installConsent();
    const settingsLink = mountComponent(UiCookieSettingsLink);
    const container = mountBanner();
    await startBrowser(harness);
    harness.controller.deny();
    await settle();
    const link = settingsLink.container.querySelector("button") as HTMLElement;
    link.focus();
    link.click();
    await settle();
    expect(document.activeElement?.tagName).toBe("SECTION");
    (container.querySelectorAll("button")[0] as HTMLElement).click();
    await settle();
    expect(document.activeElement).toBe(link);
    settingsLink.unmount();
  });
});

describe("UiCookieSettingsLink", () => {
  function mountLink() {
    mounted = mountComponent(UiCookieSettingsLink);
    return mounted.container;
  }

  it("renders nothing until the app has hydrated", async () => {
    const harness = installConsent();
    const container = mountLink();
    expect(container.querySelector("button")).toBeNull();
    await startBrowser(harness);
    expect(container.querySelector("button")?.textContent).toContain(
      "Cookie settings",
    );
  });

  it("renders nothing when no service is configured", async () => {
    const harness = installConsent({ settings: NO_SERVICES });
    const container = mountLink();
    await startBrowser(harness);
    expect(container.querySelector("button")).toBeNull();
  });

  it.each([
    ["Global Privacy Control", { globalPrivacyControl: true }],
    ["Do Not Track", { doNotTrack: "1" }],
  ] as const)("renders nothing while %s is present", async (_name, signal) => {
    const harness = installConsent({ signal });
    const container = mountLink();
    await startBrowser(harness);
    expect(container.querySelector("button")).toBeNull();
  });

  it("applies only the base class by default", async () => {
    const harness = installConsent();
    const container = mountLink();
    await startBrowser(harness);
    expect(container.querySelector("button")?.className).toBe(
      "ui-cookie-settings-link",
    );
  });

  it("renders with inherited color and decoration when inherit is set", async () => {
    const harness = installConsent();
    mounted = mountComponent(UiCookieSettingsLink, { inherit: true });
    await startBrowser(harness);
    expect(mounted.container.querySelector("button")?.className).toContain(
      "ui-cookie-settings-link--inherit",
    );
  });

  it("styles the inherit modifier after the base rule so it wins", () => {
    const source = readComponentSource("UiCookieSettingsLink");
    const inheritMatch = source.match(
      /\.ui-cookie-settings-link--inherit\s*\{[^}]*color:\s*inherit;[^}]*text-decoration:\s*inherit;/,
    );
    expect(inheritMatch).not.toBeNull();
    expect(inheritMatch?.index).toBeGreaterThan(
      source.indexOf(".ui-cookie-settings-link {"),
    );
  });

  it.each([
    ["UiCookieSettingsLink", ".ui-cookie-settings-link"],
    ["UiConsentBanner", ".ui-consent__link"],
  ])(
    "%s reads link text from --ui-link with an --ui-accent fallback",
    (name, selector) => {
      expect(readComponentSource(name)).toMatch(
        new RegExp(
          `${selector}\\s*\\{[^}]*color:\\s*var\\(--ui-link,\\s*var\\(--ui-accent\\)\\)`,
        ),
      );
    },
  );

  it("reopens the banner when clicked", async () => {
    const harness = installConsent();
    const link = mountLink();
    await startBrowser(harness);
    harness.controller.deny();
    await settle();
    expect(harness.state.isReopened.value).toBe(false);
    (link.querySelector("button") as HTMLElement).click();
    await settle();
    expect(harness.state.isReopened.value).toBe(true);
  });
});

describe("useConsent clearCookies", () => {
  const LEFTOVER_COOKIES = "_ga=1; _ga_ABC=2; other=3";
  const ALL_COOKIE_NAMES = ["_ga", "_ga_ABC", "other"];
  const NON_ANALYTICS_COOKIE_NAMES = ["other"];

  it("removes leftover _ga cookies after a decline", async () => {
    const harness = installConsent({ cookies: LEFTOVER_COOKIES });
    await startBrowser(harness);
    const consent = useConsent();
    consent.deny();
    expect(harness.cookieNames()).toEqual(ALL_COOKIE_NAMES);
    consent.clearCookies();
    expect(harness.cookieNames()).toEqual(NON_ANALYTICS_COOKIE_NAMES);
  });

  it("is safe to call before the controller has started, as on the server", () => {
    const harness = installConsent({ cookies: LEFTOVER_COOKIES });
    const consent = useConsent();
    expect(() => consent.clearCookies()).not.toThrow();
    expect(harness.cookieNames()).toEqual(ALL_COOKIE_NAMES);
  });
});
