export type SupportOutboxEntry = {
  requestId: string;
  body: string;
  createdAt: string;
  replyId: string | null;
  productId: string | null;
  variantId: string | null;
  allowTextFallback: boolean;
  status: "queued" | "sending" | "failed" | "sent";
  attempts: number;
  retryAt: number;
  serverId?: string;
};

export function supportRetryDelay(attempts: number) {
  return attempts >= 4 ? null : 1000 * 2 ** (attempts - 1);
}

// Message drafts in the outbox are kept in this tab's memory. Auth changes
// erase the queue synchronously, including entries with a request in flight.
export function createSupportOutboxStore() {
  let account: string | null = null;
  const entries = new Map<string, SupportOutboxEntry>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(listener => listener());
  return {
    setAccount(next: string | null) {
      if (next === account) return;
      account = next;
      entries.clear();
      notify();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    read(viewer: string, key: string) {
      return account && viewer === account ? entries.get(key) ?? null : null;
    },
    enqueue(viewer: string, key: string, entry: SupportOutboxEntry) {
      if (!account || viewer !== account) return false;
      const existing = entries.get(key);
      if (existing ? existing.status !== "sent" : entries.size >= 40) return false;
      entries.set(key, entry);
      notify();
      return true;
    },
    update(viewer: string, key: string, requestId: string, change: (entry: SupportOutboxEntry) => SupportOutboxEntry | null) {
      if (!account || viewer !== account) return false;
      const existing = entries.get(key);
      if (!existing || existing.requestId !== requestId) return false;
      const next = change(existing);
      if (next === existing) return false;
      if (next) entries.set(key, next);
      else entries.delete(key);
      notify();
      return true;
    },
  };
}

export const supportOutbox = createSupportOutboxStore();
