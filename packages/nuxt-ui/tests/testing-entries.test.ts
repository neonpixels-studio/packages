// @vitest-environment happy-dom
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import { mountComponent, type Mounted } from "./ui-helpers.ts";

// Every import below goes through the package's `exports` map, as a consumer's
// test would, so a wrong entry in package.json fails here.

const PACKAGE_ROOT = join(import.meta.dirname, "..");

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("@neon-pixels/nuxt-ui/testing/components", () => {
  it("exports the real components, not the stand-ins", async () => {
    const real = await import("@neon-pixels/nuxt-ui/testing/components");
    const { uiStubs } = await import("@neon-pixels/nuxt-ui/testing");
    expect(Object.keys(real).sort()).toEqual(Object.keys(uiStubs).sort());
    expect(real.UiModal).not.toBe(uiStubs.UiModal);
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
    const grant = vi.fn();
    vi.stubGlobal("useNuxtApp", () => ({
      $consentController: { grant, deny: vi.fn(), reopen: vi.fn() },
      $consentSettings: { app: "fixture", services: {} },
      $consentState: {
        status: ref("unset"),
        isHydrated: ref(true),
        isReopened: ref(false),
      },
    }));
    const { useConsent } =
      await import("@neon-pixels/nuxt-ui/testing/composables");
    const consent = useConsent();
    consent.grant();
    await nextTick();
    expect(grant).toHaveBeenCalledOnce();
    expect(consent.status.value).toBe("unset");
    expect(consent.isHydrated.value).toBe(true);
  });

  it("makes useAppearance read the stubbed app config", async () => {
    vi.stubGlobal("useAppConfig", () => ({ appearance: false }));
    const { useAppearance } =
      await import("@neon-pixels/nuxt-ui/testing/composables");
    expect(() => useAppearance()).toThrow(/useAppearance\(\) needs appearance/);
  });
});

// A plain Node process has no bundler, so no Vue plugin: it can load a `.ts`
// entry (Node strips the types) but not a `.vue` file.
function importInPlainNode(specifier: string): string {
  return execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const entry = await import(${JSON.stringify(specifier)});
       console.log(Object.keys(entry).join(","));`,
    ],
    { cwd: PACKAGE_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
}

describe("@neon-pixels/nuxt-ui/testing", () => {
  it("loads with no Vue plugin registered and still exports uiStubs", () => {
    const names = importInPlainNode("@neon-pixels/nuxt-ui/testing").split(",");
    expect(names).toContain("uiStubs");
    expect(names).toContain("UiModal");
  });

  it("needs a Vue plugin once the components entry is loaded", () => {
    expect(() =>
      importInPlainNode("@neon-pixels/nuxt-ui/testing/components"),
    ).toThrow(/\.vue/);
  });
});
