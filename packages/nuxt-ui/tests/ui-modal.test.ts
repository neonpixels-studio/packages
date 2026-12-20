// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { h } from "vue";
import UiModal from "../app/components/UiModal.vue";
import type { ModalCloseReason } from "../shared/lib/index.ts";
import { mountComponent, settle, type Mounted } from "./ui-helpers.ts";

// happy-dom implements `<dialog>` only in part: it has no focus trap, no
// inert page, and no real Escape or backdrop. The browser test in
// fixture-app.test.ts covers those; this file covers the state the component
// owns, in the order a caller sees it.

const mountedList: Mounted[] = [];

afterEach(() => {
  for (const mounted of mountedList.splice(0)) {
    mounted.unmount();
  }
  document.documentElement.removeAttribute("style");
  document.body.innerHTML = "";
});

function mountModal(props: Record<string, unknown> = {}, slots = {}) {
  const closes: ModalCloseReason[] = [];
  const mounted: Mounted = mountComponent(
    UiModal,
    {
      title: "Delete trip",
      open: true,
      "onUpdate:open": (value: boolean) => mounted.rerender({ open: value }),
      onClose: (reason: ModalCloseReason) => closes.push(reason),
      ...props,
    },
    slots,
  );
  mountedList.push(mounted);
  const dialog = mounted.container.querySelector("dialog") as HTMLDialogElement;
  return { mounted, dialog, closes };
}

describe("UiModal", () => {
  it("is labelled by its title", async () => {
    const { dialog } = mountModal();
    await settle();
    const heading = dialog.querySelector("h2") as HTMLElement;
    expect(dialog.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(heading.textContent?.trim()).toBe("Delete trip");
  });

  it("keeps the heading when the title slot replaces the text", async () => {
    const { dialog } = mountModal({}, { title: () => "Custom title" });
    await settle();
    const heading = dialog.querySelector("h2") as HTMLElement;
    expect(heading.textContent?.trim()).toBe("Custom title");
    expect(dialog.getAttribute("aria-labelledby")).toBe(heading.id);
  });

  it("renders the default and footer slots, and no footer without one", async () => {
    const withFooter = mountModal(
      {},
      { default: () => "Body text", footer: () => "Footer text" },
    );
    expect(withFooter.dialog.textContent).toContain("Body text");
    expect(withFooter.dialog.querySelector("footer")?.textContent).toBe(
      "Footer text",
    );
    const withoutFooter = mountModal({}, { default: () => "Body" });
    expect(withoutFooter.dialog.querySelector("footer")).toBeNull();
  });

  it("opens as a modal dialog when open is true at mount", async () => {
    const { dialog } = mountModal();
    await settle();
    expect(dialog.open).toBe(true);
  });

  it("stays closed while open is false", async () => {
    const { dialog } = mountModal({ open: false });
    await settle();
    expect(dialog.open).toBe(false);
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("locks scrolling while open and restores the previous value on close", async () => {
    document.documentElement.style.overflow = "scroll";
    const { dialog, mounted } = mountModal();
    await settle();
    expect(document.documentElement.style.overflow).toBe("hidden");
    mounted.rerender({ open: false });
    await settle();
    expect(dialog.open).toBe(false);
    expect(document.documentElement.style.overflow).toBe("scroll");
  });

  it("restores scrolling and focus when unmounted while open", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const { mounted } = mountModal();
    await settle();
    expect(document.documentElement.style.overflow).toBe("hidden");
    mounted.unmount();
    mountedList.pop();
    expect(document.documentElement.style.overflow).toBe("");
    expect(document.activeElement).toBe(opener);
  });

  it("returns focus to the element that had it before opening", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const { mounted } = mountModal({ open: false });
    mounted.rerender({ open: true });
    await settle();
    expect(document.activeElement).not.toBe(opener);
    mounted.rerender({ open: false });
    await settle();
    expect(document.activeElement).toBe(opener);
  });

  it("focuses the first autofocus element, else the first focusable element", async () => {
    const withAutofocus = mountModal(
      {},
      {
        default: () => [
          h("button", { id: "first" }, "first"),
          h("input", { id: "wanted", autofocus: true }),
        ],
      },
    );
    await settle();
    expect(document.activeElement?.id).toBe("wanted");
    withAutofocus.mounted.unmount();
    mountedList.pop();
    const plain = mountModal(
      {},
      { default: () => [h("button", { id: "only" }, "only")] },
    );
    await settle();
    expect(document.activeElement?.id).toBe("only");
    expect(plain.dialog.open).toBe(true);
  });

  it("closes on Escape with the reason escape, once, when dismissible", async () => {
    const { dialog, closes } = mountModal();
    await settle();
    const cancel = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(cancel);
    await settle();
    expect(cancel.defaultPrevented).toBe(true);
    expect(closes).toEqual(["escape"]);
    expect(dialog.open).toBe(false);
  });

  it("closes on the Escape key itself, which the browser would otherwise turn into a second close request", async () => {
    const { dialog, closes } = mountModal();
    await settle();
    const keydown = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    dialog.dispatchEvent(keydown);
    await settle();
    expect(keydown.defaultPrevented).toBe(true);
    expect(closes).toEqual(["escape"]);
  });

  it("leaves the modal open when a control inside already handled Escape", async () => {
    const { dialog, closes } = mountModal(
      {},
      {
        default: () =>
          h("input", {
            id: "popup-owner",
            onKeydown: (event: KeyboardEvent) => event.preventDefault(),
          }),
      },
    );
    await settle();
    dialog.querySelector("#popup-owner")?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    await settle();
    expect(closes).toEqual([]);
    expect(dialog.open).toBe(true);
  });

  it("closes only the inner modal when Escape is pressed inside one nested in another", async () => {
    const innerCloses: ModalCloseReason[] = [];
    const inner = h(UiModal, {
      title: "Inner",
      open: true,
      onClose: (reason: ModalCloseReason) => innerCloses.push(reason),
    });
    const { dialog, closes } = mountModal({}, { default: () => inner });
    await settle();
    const innerDialog = dialog.querySelector("dialog") as HTMLDialogElement;
    innerDialog.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    await settle();
    expect(innerCloses).toEqual(["escape"]);
    expect(closes).toEqual([]);
    expect(dialog.open).toBe(true);
  });

  it("reports programmatic, not an earlier refused Escape, when the parent later closes it", async () => {
    const { dialog, mounted, closes } = mountModal({
      "onUpdate:open": () => undefined,
    });
    await settle();
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    await settle();
    expect(closes).toEqual([]);
    mounted.rerender({ open: false });
    await settle();
    expect(closes).toEqual(["programmatic"]);
  });

  it("shows the dialog again when the browser closes it and the parent keeps it open", async () => {
    const { dialog, closes } = mountModal({ "onUpdate:open": () => undefined });
    await settle();
    dialog.close();
    dialog.dispatchEvent(new Event("close"));
    await settle();
    expect(dialog.open).toBe(true);
    expect(closes).toEqual([]);
    expect(document.documentElement.style.overflow).toBe("hidden");
  });

  it("shows a non-dismissible dialog again when the browser closes it, without emitting", async () => {
    const updates: boolean[] = [];
    const { dialog, closes } = mountModal({
      dismissible: false,
      "onUpdate:open": (value: boolean) => updates.push(value),
    });
    await settle();
    document.body.focus();
    dialog.close();
    dialog.dispatchEvent(new Event("close"));
    await settle();
    expect(dialog.open).toBe(true);
    expect(
      dialog.contains(document.activeElement) ||
        document.activeElement === dialog,
    ).toBe(true);
    expect(updates).toEqual([]);
    expect(closes).toEqual([]);
    expect(document.documentElement.style.overflow).toBe("hidden");
  });

  it("sets margin auto on the dialog so a margin reset does not move it", () => {
    const modalSource = readFileSync(
      join(__dirname, "../app/components/UiModal.vue"),
      "utf8",
    );
    const rule = /\.ui-modal \{([^}]*)\}/.exec(modalSource);
    expect(rule?.[1]).toMatch(/margin:\s*auto;/);
  });

  it("uses the md size by default", async () => {
    const { dialog } = mountModal();
    await settle();
    expect(dialog.classList.contains("ui-modal--md")).toBe(true);
    expect(dialog.className).not.toMatch(/ui-modal--(sm|lg)/);
  });

  it.each(["sm", "md", "lg"])("applies the %s size class", async (size) => {
    const { dialog } = mountModal({ size });
    await settle();
    expect(dialog.classList.contains(`ui-modal--${size}`)).toBe(true);
    expect(dialog.className.match(/ui-modal--/g)).toHaveLength(1);
  });

  it("falls back to md for an unknown size", async () => {
    const { dialog } = mountModal({ size: "huge" });
    await settle();
    expect(dialog.classList.contains("ui-modal--md")).toBe(true);
    expect(dialog.className).not.toContain("huge");
  });

  it("maps each size to its width and clamps every width to the viewport", () => {
    const modalSource = readFileSync(
      join(__dirname, "../app/components/UiModal.vue"),
      "utf8",
    );
    const widthOf = (size: string) =>
      new RegExp(
        `\\.ui-modal--${size} \\{\\s*--ui-modal-width:\\s*([^;]+);`,
      ).exec(modalSource)?.[1];
    expect(widthOf("sm")).toBe("24rem");
    expect(widthOf("md")).toBe("32rem");
    expect(widthOf("lg")).toBe("48rem");
    const rule = /\.ui-modal \{([^}]*)\}/.exec(modalSource);
    expect(rule?.[1]).toMatch(
      /width:\s*min\(var\(--ui-modal-width, 32rem\), calc\(100vw - 2rem\)\);/,
    );
  });

  it("ignores the close event of its own close() once it has been reopened", async () => {
    const { dialog, mounted, closes } = mountModal();
    await settle();
    mounted.rerender({ open: false });
    await settle();
    mounted.rerender({ open: true });
    await settle();
    dialog.dispatchEvent(new Event("close"));
    await settle();
    expect(dialog.open).toBe(true);
    expect(closes).toEqual(["programmatic"]);
  });

  it("closes with reason programmatic when the browser closes it and the parent accepts", async () => {
    const { dialog, closes } = mountModal();
    await settle();
    dialog.close();
    dialog.dispatchEvent(new Event("close"));
    await settle();
    expect(dialog.open).toBe(false);
    expect(closes).toEqual(["programmatic"]);
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("ignores the Escape key when not dismissible, and still stops the browser acting on it", async () => {
    const { dialog, closes } = mountModal({ dismissible: false });
    await settle();
    const keydown = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    dialog.dispatchEvent(keydown);
    await settle();
    expect(keydown.defaultPrevented).toBe(true);
    expect(closes).toEqual([]);
    expect(dialog.open).toBe(true);
  });

  it("ignores Escape and the backdrop when not dismissible", async () => {
    const { dialog, closes } = mountModal({ dismissible: false });
    await settle();
    const cancel = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(cancel);
    dialog.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    dialog.click();
    await settle();
    expect(cancel.defaultPrevented).toBe(true);
    expect(closes).toEqual([]);
    expect(dialog.open).toBe(true);
  });

  it("renders no header and no close button by default", async () => {
    const { dialog } = mountModal({}, { default: () => "Body" });
    await settle();
    const markup = (
      dialog.querySelector(".ui-modal__panel") as HTMLElement
    ).innerHTML
      .replace(/id="[^"]*"/, 'id="title"')
      .replace(/<!--.*?-->/g, "")
      .replace(/ data-v-[a-z0-9]+=""/g, "");
    expect(markup).toMatchInlineSnapshot(
      `"<h2 id="title" class="ui-modal__title">Delete trip</h2><div class="ui-modal__body">Body</div>"`,
    );
  });

  it("renders a close button named Close in the header when closable", async () => {
    const { dialog } = mountModal({ closable: true });
    await settle();
    const header = dialog.querySelector("div.ui-modal__header") as HTMLElement;
    const button = header.querySelector("button") as HTMLButtonElement;
    expect(header.querySelector("h2")?.textContent?.trim()).toBe("Delete trip");
    expect(button.type).toBe("button");
    expect(button.getAttribute("aria-label")).toBe("Close");
    expect(dialog.getAttribute("aria-labelledby")).toBe(
      header.querySelector("h2")?.id,
    );
  });

  it("keeps the title slot inside the header when closable", async () => {
    const { dialog } = mountModal(
      { closable: true },
      { title: () => "Custom title" },
    );
    await settle();
    const heading = dialog.querySelector(".ui-modal__header h2") as HTMLElement;
    expect(heading.textContent?.trim()).toBe("Custom title");
    expect(dialog.getAttribute("aria-labelledby")).toBe(heading.id);
  });

  it("removes the close button when dismissible turns false while open", async () => {
    const { mounted, dialog } = mountModal({ closable: true });
    await settle();
    expect(dialog.querySelector(".ui-modal__close")).not.toBeNull();
    mounted.rerender({ dismissible: false });
    await settle();
    expect(dialog.querySelector(".ui-modal__close")).toBeNull();
    expect(dialog.open).toBe(true);
  });

  it("keeps focus inside the dialog when the focused close button is removed", async () => {
    const { mounted, dialog } = mountModal({ closable: true });
    await settle();
    (dialog.querySelector(".ui-modal__close") as HTMLElement).focus();
    mounted.rerender({ dismissible: false });
    await settle();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("focuses the close button first when the body has nothing with autofocus", async () => {
    const { dialog } = mountModal(
      { closable: true },
      { default: () => h("input") },
    );
    await settle();
    expect(document.activeElement).toBe(
      dialog.querySelector(".ui-modal__close"),
    );
  });

  it.each([[""], ["  "]])(
    "falls back to Close when closeLabel is blank (%j)",
    async (closeLabel) => {
      const { dialog } = mountModal({ closable: true, closeLabel });
      await settle();
      expect(
        dialog.querySelector(".ui-modal__close")?.getAttribute("aria-label"),
      ).toBe("Close");
    },
  );

  it("names the close button from closeLabel", async () => {
    const { dialog } = mountModal({ closable: true, closeLabel: "Dismiss" });
    await settle();
    expect(
      dialog.querySelector(".ui-modal__close")?.getAttribute("aria-label"),
    ).toBe("Dismiss");
  });

  it("closes with the reason close-button when the close button is clicked", async () => {
    const { dialog, closes } = mountModal({ closable: true });
    await settle();
    (dialog.querySelector(".ui-modal__close") as HTMLButtonElement).click();
    await settle();
    expect(closes).toEqual(["close-button"]);
    expect(dialog.open).toBe(false);
  });

  it("does not render the close button when not dismissible", async () => {
    const { dialog } = mountModal({ closable: true, dismissible: false });
    await settle();
    expect(dialog.querySelector(".ui-modal__close")).toBeNull();
    expect(dialog.querySelector(".ui-modal__header")).toBeNull();
  });

  it("closes on a click that starts and ends on the backdrop", async () => {
    const { dialog, closes } = mountModal();
    await settle();
    dialog.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    dialog.click();
    await settle();
    expect(closes).toEqual(["backdrop"]);
  });

  it("does not close when a click starts inside the dialog and ends on the backdrop", async () => {
    const { dialog, closes } = mountModal(
      {},
      { default: () => h("button", { id: "inside" }, "x") },
    );
    await settle();
    const inside = dialog.querySelector("#inside") as HTMLElement;
    inside.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    dialog.click();
    await settle();
    expect(closes).toEqual([]);
    expect(dialog.open).toBe(true);
  });

  it("does not close on a click inside the panel", async () => {
    const { dialog, closes } = mountModal(
      {},
      { default: () => h("button", { id: "inside" }, "x") },
    );
    await settle();
    const inside = dialog.querySelector("#inside") as HTMLElement;
    inside.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    inside.click();
    await settle();
    expect(closes).toEqual([]);
  });

  it("emits close with the reason programmatic when the caller closes it, once", async () => {
    const { mounted, closes } = mountModal();
    await settle();
    mounted.rerender({ open: false });
    await settle();
    mounted.rerender({ open: false });
    await settle();
    expect(closes).toEqual(["programmatic"]);
  });

  it("emits update:open with false when dismissed", async () => {
    const onUpdate = vi.fn();
    const { dialog } = mountModal({ "onUpdate:open": onUpdate });
    await settle();
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(onUpdate).toHaveBeenCalledWith(false);
  });
});

describe("two modals open at once", () => {
  async function openTwo() {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const first = mountModal({ open: false, title: "First" });
    first.mounted.rerender({ open: true });
    await settle();
    const innerOpener = document.createElement("button");
    first.dialog.append(innerOpener);
    innerOpener.focus();
    const second = mountModal({ open: false, title: "Second" });
    second.mounted.rerender({ open: true });
    await settle();
    return { opener, innerOpener, first, second };
  }

  it("restores focus and scrolling when closed top first", async () => {
    const { opener, innerOpener, first, second } = await openTwo();
    second.mounted.rerender({ open: false });
    await settle();
    expect(document.activeElement).toBe(innerOpener);
    expect(document.documentElement.style.overflow).toBe("hidden");
    first.mounted.rerender({ open: false });
    await settle();
    expect(document.activeElement).toBe(opener);
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("restores focus and scrolling when closed bottom first", async () => {
    const { opener, first, second } = await openTwo();
    first.mounted.rerender({ open: false });
    await settle();
    expect(document.documentElement.style.overflow).toBe("hidden");
    second.mounted.rerender({ open: false });
    await settle();
    expect(document.activeElement).toBe(opener);
    expect(document.documentElement.style.overflow).toBe("");
  });
});
