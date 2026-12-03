import type { AppearanceField, AppearanceSnapshot } from "./types.ts";

export interface SaveQueue {
  enqueue: (
    snapshot: AppearanceSnapshot,
    changed: readonly AppearanceField[],
  ) => Promise<void>;
  // Drops the fields held back for the next save (changes made with no adapter, or by a failed save).
  forget: () => void;
}

type Sender = (
  snapshot: AppearanceSnapshot,
  changed: readonly AppearanceField[],
) => Promise<void>;

interface PendingSave {
  snapshot: AppearanceSnapshot;
  changed: Set<AppearanceField>;
}

// While one save runs, later changes collapse into one further call carrying
// only the newest values and the union of the fields changed meanwhile. A
// failed save is reported and never rejects.
export function createSaveQueue(
  getSender: () => Sender | undefined,
  warn: (message: string, error: unknown) => void = console.warn,
): SaveQueue {
  let running: Promise<void> | undefined;
  let pending: PendingSave | undefined;
  // Fields of a failed save, sent again with the next one.
  const unsaved = new Set<AppearanceField>();

  async function sendOnce(save: PendingSave): Promise<void> {
    const sender = getSender();
    if (!sender) {
      save.changed.forEach((field) => unsaved.add(field));
      return;
    }
    try {
      await sender(save.snapshot, [...save.changed]);
    } catch (error) {
      warn("Could not save appearance to the account.", error);
      const target = pending?.changed ?? unsaved;
      save.changed.forEach((field) => target.add(field));
    }
  }

  async function drain(): Promise<void> {
    while (pending) {
      const next = pending;
      pending = undefined;
      await sendOnce(next);
    }
    running = undefined;
  }

  function enqueue(
    snapshot: AppearanceSnapshot,
    changed: readonly AppearanceField[],
  ): Promise<void> {
    pending = {
      snapshot,
      changed: new Set([...unsaved, ...(pending?.changed ?? []), ...changed]),
    };
    unsaved.clear();
    running ??= drain();
    return running;
  }

  function forget(): void {
    unsaved.clear();
  }

  return { enqueue, forget };
}
