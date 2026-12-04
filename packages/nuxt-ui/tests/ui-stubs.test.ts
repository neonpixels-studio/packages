// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { uiStubs } from "../testing/index.ts";
import { mountComponent, type Mounted } from "./ui-helpers.ts";

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

function mountPage(content: () => ReturnType<typeof h>) {
  const page = defineComponent({
    components: uiStubs,
    render: content,
  });
  mounted = mountComponent(page);
  return mounted.container;
}

describe("the testing stubs", () => {
  it("covers every component the layer ships", () => {
    expect(Object.keys(uiStubs).sort()).toEqual([
      "UiButton",
      "UiConsentBanner",
      "UiCookieSettingsLink",
      "UiField",
      "UiInput",
      "UiModal",
      "UiTextarea",
    ]);
  });

  it("mounts a page that uses them without Nuxt auto-imports", () => {
    const onSave = vi.fn();
    const container = mountPage(() =>
      h("main", [
        h(uiStubs.UiInput!, { label: "Name", modelValue: "Ada" }),
        h(uiStubs.UiButton!, { onClick: onSave }, () => "Save"),
        h(uiStubs.UiModal!, { open: true, title: "Sure?" }, () => "Body"),
        h(uiStubs.UiModal!, { open: false, title: "Hidden" }, () => "Never"),
        h(uiStubs.UiCookieSettingsLink!),
      ]),
    );
    expect(container.querySelector("input")?.value).toBe("Ada");
    expect(container.querySelector("label")?.textContent).toBe("Name");
    expect(container.textContent).toContain("Body");
    expect(container.textContent).not.toContain("Never");
    expect(container.textContent).toContain("Cookie settings");
    (container.querySelector("button") as HTMLElement).click();
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("accepts the closable and closeLabel props on the modal stub without leaking them as attributes", () => {
    const container = mountPage(() =>
      h(uiStubs.UiModal!, {
        open: true,
        title: "Sure?",
        closable: true,
        closeLabel: "Dismiss",
      }),
    );
    const dialog = container.querySelector("[role=dialog]") as HTMLElement;
    expect(dialog.hasAttribute("closable")).toBe(false);
    expect(dialog.hasAttribute("closelabel")).toBe(false);
    expect(dialog.hasAttribute("close-label")).toBe(false);
  });

  it("accepts the inherit prop on the cookie settings link without leaking it as an attribute", () => {
    const container = mountPage(() =>
      h(uiStubs.UiCookieSettingsLink!, { inherit: true }),
    );
    const button = container.querySelector("button") as HTMLElement;
    expect(button.textContent).toBe("Cookie settings");
    expect(button.hasAttribute("inherit")).toBe(false);
  });

  it("gives every field of a page its own id, with the label pointing at its own control", () => {
    const container = mountPage(() =>
      h("form", [
        h(uiStubs.UiInput!, { label: "Email" }),
        h(uiStubs.UiInput!, { label: "Name" }),
        h(uiStubs.UiTextarea!, { label: "Notes" }),
      ]),
    );
    const labels = Array.from(container.querySelectorAll("label"));
    const ids = labels.map((label) => label.getAttribute("for"));
    expect(new Set(ids).size).toBe(3);
    for (const label of labels) {
      const control = container.querySelector(`#${label.getAttribute("for")}`);
      expect(control).not.toBeNull();
    }
  });

  it("ties hint and error to the control and marks it invalid, like the component", () => {
    const container = mountPage(() =>
      h(uiStubs.UiInput!, {
        label: "Email",
        hint: "A hint",
        error: "An error",
      }),
    );
    const input = container.querySelector("input") as HTMLInputElement;
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const [first, second] = (
      input.getAttribute("aria-describedby") ?? ""
    ).split(" ");
    expect(container.querySelector(`#${first}`)?.textContent).toBe("An error");
    expect(container.querySelector(`#${second}`)?.textContent).toBe("A hint");
  });

  it("renders a disabled link like the component does, and marks a loading button busy", () => {
    const container = mountPage(() =>
      h("div", [
        h(uiStubs.UiButton!, { to: "/x", disabled: true }, () => "Link"),
        h(uiStubs.UiButton!, { loading: true }, () => "Save"),
      ]),
    );
    const link = container.querySelector("[role=link]");
    expect(link?.hasAttribute("href")).toBe(false);
    expect(container.querySelector("a")).toBeNull();
    const button = container.querySelector("button");
    expect(button?.getAttribute("aria-busy")).toBe("true");
    expect(button?.disabled).toBe(true);
  });

  it("gives UiField's slot an id, describedBy, and invalid", () => {
    const seen: Record<string, unknown>[] = [];
    mountPage(() =>
      h(
        uiStubs.UiField!,
        { label: "Plan", error: "Pick one" },
        {
          default: (props: Record<string, unknown>) => {
            seen.push(props);
            return null;
          },
        },
      ),
    );
    expect(seen[0]).toMatchObject({ invalid: true });
    expect(typeof seen[0]?.id).toBe("string");
  });
});
