import type { ConsentStorage } from "./types.ts";

/**
 * Wraps browser storage so blocked storage never breaks consent. The resolver
 * runs on every call, because merely reading the storage property can throw.
 * A write that storage refuses is kept in memory for the page, so the choice
 * still applies; it just does not persist. A write that storage accepts but
 * does not keep counts as refused. `isPersisted` tells the two apart. Never throws.
 */
export function createBrowserStorage(
  resolveStorage: () => ConsentStorage,
): ConsentStorage {
  const memory = new Map<string, string>();

  function readPersistent(key: string): string | null {
    try {
      return resolveStorage().getItem(key);
    } catch {
      return null;
    }
  }

  function removePersistent(key: string): void {
    try {
      resolveStorage().removeItem(key);
    } catch {
      // Nothing persisted to remove.
    }
  }

  /** True only when storage accepted the write and now returns it. */
  function writePersistent(key: string, value: string): boolean {
    try {
      const persistentStorage = resolveStorage();
      persistentStorage.setItem(key, value);
      return persistentStorage.getItem(key) === value;
    } catch {
      return false;
    }
  }

  return {
    getItem(key) {
      // A value kept in memory is newer than whatever storage still holds.
      return memory.get(key) ?? readPersistent(key);
    },
    setItem(key, value) {
      if (writePersistent(key, value)) {
        memory.delete(key);
        return;
      }
      memory.set(key, value);
      // Never let an older stored choice outlive the one just made.
      removePersistent(key);
    },
    isPersisted(key) {
      return !memory.has(key);
    },
    removeItem(key) {
      const wasHeldInMemory = memory.delete(key);
      // While a write is refused, keep every other stored value (such as a
      // legacy key being migrated) so a failed write cannot lose a choice.
      if (!wasHeldInMemory && memory.size > 0) {
        return;
      }
      removePersistent(key);
    },
  };
}
