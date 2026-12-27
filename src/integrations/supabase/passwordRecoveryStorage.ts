import type { PreviewAuthStorage } from "./previewAuthStorage";

/**
 * Mail apps open the recovery link in a new tab, and a new tab cannot read the
 * sessionStorage of the tab that asked for it. Only the one-time PKCE proof is
 * shared through localStorage: it is useless without the emailed code. Session
 * tokens stay in memory and are never written to the browser from here.
 */
export function passwordRecoveryStorage(): PreviewAuthStorage {
  const memory = new Map<string, string>();
  const shared = (key: string) => {
    if (typeof window === "undefined" || !key.endsWith("-code-verifier")) return null;
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  };

  return {
    getItem: (key) => {
      try {
        return shared(key)?.getItem(key) ?? memory.get(key) ?? null;
      } catch {
        return memory.get(key) ?? null;
      }
    },
    setItem: (key, value) => {
      try {
        const storage = shared(key);
        if (storage) return storage.setItem(key, value);
      } catch {
        // Blocked or full storage: the link still works in this tab.
      }
      memory.set(key, value);
    },
    removeItem: (key) => {
      memory.delete(key);
      try {
        shared(key)?.removeItem(key);
      } catch {
        // Blocked storage has nothing to remove.
      }
    },
  };
}
