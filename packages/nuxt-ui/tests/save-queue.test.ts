import { describe, expect, it, vi } from "vitest";
import {
  createSaveQueue,
  type AppearanceSnapshot,
} from "../shared/lib/index.ts";

function deferred() {
  let finish: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return { promise, finish };
}

const snapshot = (accent: string): AppearanceSnapshot => ({
  theme: "dark",
  accent,
});

describe("the save queue", () => {
  it("collapses changes made during a save into one further call", async () => {
    const gates = [deferred(), deferred()];
    const saved: AppearanceSnapshot[] = [];
    const save = vi.fn(async (value: AppearanceSnapshot, _changed: unknown) => {
      saved.push(value);
      await gates[saved.length - 1]?.promise;
    });
    const queue = createSaveQueue(() => save);

    const done = queue.enqueue(snapshot("a"), ["accent"]);
    void queue.enqueue(snapshot("b"), ["accent"]);
    void queue.enqueue(snapshot("c"), ["theme"]);
    expect(save).toHaveBeenCalledTimes(1);

    gates[0]?.finish();
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    gates[1]?.finish();
    await done;
    expect(saved.map((value) => value.accent)).toEqual(["a", "c"]);
    expect(save.mock.calls[0]?.[1]).toEqual(["accent"]);
    expect(save.mock.calls[1]?.[1]).toEqual(["accent", "theme"]);
  });

  it("sends again after the queue went idle", async () => {
    const save = vi.fn(async () => undefined);
    const queue = createSaveQueue(() => save);
    await queue.enqueue(snapshot("a"), []);
    await queue.enqueue(snapshot("b"), []);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("reports a failed save and keeps going", async () => {
    const warn = vi.fn();
    const save = vi
      .fn<(value: AppearanceSnapshot, changed: unknown) => Promise<void>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(undefined);
    const queue = createSaveQueue(() => save, warn);
    await expect(queue.enqueue(snapshot("a"), [])).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    await queue.enqueue(snapshot("b"), []);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("sends the fields of a failed save again with the next one", async () => {
    const save = vi
      .fn<(value: AppearanceSnapshot, changed: unknown) => Promise<void>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(undefined);
    const queue = createSaveQueue(() => save, vi.fn());
    await queue.enqueue(snapshot("a"), ["theme"]);
    await queue.enqueue(snapshot("b"), ["accent"]);
    expect(save.mock.calls[1]?.[1]).toEqual(["theme", "accent"]);
  });

  it("moves the fields of a failed save onto a save already waiting", async () => {
    const gate = deferred();
    const save = vi
      .fn<(value: AppearanceSnapshot, changed: unknown) => Promise<void>>()
      .mockImplementationOnce(async () => {
        await gate.promise;
        throw new Error("offline");
      })
      .mockResolvedValue(undefined);
    const queue = createSaveQueue(() => save, vi.fn());
    const done = queue.enqueue(snapshot("a"), ["theme"]);
    void queue.enqueue(snapshot("b"), ["accent"]);
    gate.finish();
    await done;
    expect(save.mock.calls[1]?.[1]).toEqual(["accent", "theme"]);
  });

  it("keeps the fields changed before an adapter was registered", async () => {
    const save = vi.fn(
      async (_value: AppearanceSnapshot, _changed: unknown) => undefined,
    );
    const registry: { sender?: typeof save } = {};
    const queue = createSaveQueue(() => registry.sender);
    await queue.enqueue(snapshot("a"), ["theme"]);
    registry.sender = save;
    await queue.enqueue(snapshot("b"), ["accent"]);
    expect(save.mock.calls[0]?.[1]).toEqual(["theme", "accent"]);
  });

  it("keeps the fields of a failed save when the adapter is gone by the next one", async () => {
    const gate = deferred();
    const save = vi
      .fn<(value: AppearanceSnapshot, changed: unknown) => Promise<void>>()
      .mockImplementationOnce(async () => {
        await gate.promise;
        throw new Error("offline");
      })
      .mockResolvedValue(undefined);
    const registry: { sender?: typeof save } = { sender: save };
    const queue = createSaveQueue(() => registry.sender, vi.fn());
    const first = queue.enqueue(snapshot("a"), ["theme"]);
    void queue.enqueue(snapshot("b"), ["accent"]);
    registry.sender = undefined;
    gate.finish();
    await first;
    expect(save).toHaveBeenCalledTimes(1);
    registry.sender = save;
    await queue.enqueue(snapshot("c"), ["accent"]);
    expect(save.mock.calls[1]?.[1]).toEqual(["accent", "theme"]);
  });

  it("does nothing without an adapter", async () => {
    const queue = createSaveQueue(() => undefined);
    await expect(queue.enqueue(snapshot("a"), [])).resolves.toBeUndefined();
  });
});
