// @vitest-environment happy-dom
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { mountComponent, type Mounted } from "./ui-helpers.ts";

// Every import below goes through the package's `exports` map, as a consumer's
// test would, so a wrong entry in package.json fails here.

const CHILD_PROCESS_TIMEOUT_MS = 20_000;
const TEST_TIMEOUT_MS = CHILD_PROCESS_TIMEOUT_MS + 5_000;
const PACKAGE_ROOT = join(import.meta.dirname, "..");

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

// The one Nuxt global the README documents for `useConsent` and the consent
// components.
function stubConsentApp(status: string) {
  const grant = vi.fn();
  const state = {
    status: ref(status),
    isHydrated: ref(true),
    isReopened: ref(false),
  };
  vi.stubGlobal("useNuxtApp", () => ({
    $consentController: { grant, deny: vi.fn(), reopen: vi.fn() },
    $consentSettings: {
      app: "fixture",
      services: { analytics: { measurementId: "G-TEST" } },
    },
    $consentState: state,
  }));
  return { grant, state };
}

describe("@neon-pixels/nuxt-ui/testing/components", () => {
  it("mounts every real component with only the documented stubs", async () => {
    stubConsentApp("unset");
    const real = await import("@neon-pixels/nuxt-ui/testing/components");
    const propsByName: Record<string, Record<string, unknown>> = {
      UiField: { label: "Name" },
      UiInput: { label: "Name" },
      UiTextarea: { label: "Notes" },
      UiModal: { title: "Title" },
      UiButton: { to: "/somewhere" },
      UiConsentBanner: { privacyHref: "/privacy" },
    };
    for (const [name, component] of Object.entries(real)) {
      mounted = mountComponent(component, propsByName[name] ?? {});
      expect(mounted.container.firstElementChild, name).not.toBeNull();
      expect(mounted.container.querySelector("nuxtlink"), name).toBeNull();
      mounted.unmount();
      mounted = undefined;
    }
  });

  it("exports the real components, not the stand-ins", async () => {
    const real = await import("@neon-pixels/nuxt-ui/testing/components");
    const { uiStubs } = await import("@neon-pixels/nuxt-ui/testing");
    expect(Object.keys(real).sort()).toEqual(Object.keys(uiStubs).sort());
    for (const name of Object.keys(uiStubs)) {
      expect(real[name as keyof typeof real], name).not.toBe(uiStubs[name]);
    }
  });

  it("mounts the real UiModal as a <dialog> the stub does not render", async () => {
    const { UiModal } = await import("@neon-pixels/nuxt-ui/testing/components");
    const { uiStubs } = await import("@neon-pixels/nuxt-ui/testing");

    mounted = mountComponent(UiModal, { title: "Delete trip", open: false });
    const dialog = mounted.container.querySelector("dialog");
    expect(dialog).not.toBeNull();
    expect(dialog?.hasAttribute("open")).toBe(false);
    expect(dialog?.getAttribute("aria-labelledby")).toBe(
      dialog?.querySelector("h2")?.id,
    );
    mounted.unmount();
    mounted = undefined;

    mounted = mountComponent(uiStubs.UiModal!, {
      title: "Delete trip",
      open: false,
    });
    expect(mounted.container.querySelector("dialog")).toBeNull();
  });
});

describe("@neon-pixels/nuxt-ui/testing/composables", () => {
  it("exports useConsent and useAppearance", async () => {
    const composables =
      await import("@neon-pixels/nuxt-ui/testing/composables");
    expect(Object.keys(composables).sort()).toEqual([
      "useAppearance",
      "useConsent",
    ]);
  });

  it("drives the real useConsent through the stubbed Nuxt app", async () => {
    const { grant, state } = stubConsentApp("granted");
    const { useConsent } =
      await import("@neon-pixels/nuxt-ui/testing/composables");
    const consent = useConsent();
    consent.grant();
    expect(grant).toHaveBeenCalledOnce();
    state.status.value = "denied";
    expect(consent.status.value).toBe("denied");
  });

  it("drives the real useAppearance through the stubbed Nuxt app", async () => {
    vi.stubGlobal("useAppConfig", () => ({ appearance: {} }));
    const setTheme = vi.fn();
    const theme = ref("dark");
    vi.stubGlobal("useNuxtApp", () => ({
      $appearanceController: { setTheme },
      $appearanceConfig: { accents: ["teal"] },
      $appearanceState: {
        theme,
        systemDark: ref(false),
        accent: ref("teal"),
      },
    }));
    const { useAppearance } =
      await import("@neon-pixels/nuxt-ui/testing/composables");
    const appearance = useAppearance();
    appearance.setTheme("light");
    expect(setTheme).toHaveBeenCalledWith("light");
    expect(appearance.resolvedTheme.value).toBe("dark");
    theme.value = "light";
    expect(appearance.resolvedTheme.value).toBe("light");
    expect(appearance.accents).toEqual(["teal"]);
  });

  it("makes useAppearance read the stubbed app config", async () => {
    vi.stubGlobal("useAppConfig", () => ({ appearance: false }));
    const { useAppearance } =
      await import("@neon-pixels/nuxt-ui/testing/composables");
    expect(() => useAppearance()).toThrow(/useAppearance\(\) needs appearance/);
  });
});

// A plain Node process has no bundler, so no Vue plugin. This checks that the
// stubs entry has no `.vue` dependency; it is not how a consumer loads it.
function importInPlainNode(specifier: string): string {
  return execFileSync(
    process.execPath,
    [
      "--experimental-strip-types",
      "--input-type=module",
      "-e",
      `const entry = await import(${JSON.stringify(specifier)});
       console.log(Object.keys(entry).join(","));`,
    ],
    {
      cwd: PACKAGE_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: CHILD_PROCESS_TIMEOUT_MS,
    },
  ).trim();
}

describe("@neon-pixels/nuxt-ui/testing", () => {
  it(
    "loads with no Vue plugin registered and still exports uiStubs",
    () => {
      const names = importInPlainNode("@neon-pixels/nuxt-ui/testing").split(
        ",",
      );
      expect(names).toContain("uiStubs");
      expect(names).toContain("UiModal");
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "needs a Vue plugin once the components entry is loaded",
    () => {
      expect(() =>
        importInPlainNode("@neon-pixels/nuxt-ui/testing/components"),
      ).toThrow(/ERR_UNKNOWN_FILE_EXTENSION/);
    },
    TEST_TIMEOUT_MS,
  );
});
