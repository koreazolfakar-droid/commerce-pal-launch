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

/** `retryAfter`: seconds that the server asked to wait; at most a minute is honoured. */
export function supportRetryDelay(attempts: number, retryAfter = 0) {
  return attempts >= 4 ? null : Math.max(1000 * 2 ** (attempts - 1), Math.min(retryAfter, 60) * 1000);
}

// Pending content remains in tab memory, not unencrypted browser storage.
export const SUPPORT_OUTBOX_LIMIT = 20;
const EMPTY: readonly SupportOutboxEntry[] = [];
export function createSupportOutboxStore() {
  let account: string | null = null;
  const entries = new Map<string, readonly SupportOutboxEntry[]>();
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
    readAll(viewer: string, key: string): readonly SupportOutboxEntry[] {
      return account && viewer === account ? entries.get(key) ?? EMPTY : EMPTY;
    },
    read(viewer: string, key: string) {
      return account && viewer === account ? entries.get(key)?.[0] ?? null : null;
    },
    work(viewer:string): {key:string;entry:SupportOutboxEntry}[] {
      if(!account||viewer!==account)return [];
      return [...entries].flatMap(([key,queue])=>{const entry=queue.find(item=>item.status!=="sent");return entry?.status==="queued"?[{key,entry}]:[];});
    },
    hasUnsent() {
      return [...entries.values()].some(queue=>queue.some(entry=>entry.status!=="sent"));
    },
    enqueue(viewer: string, key: string, entry: SupportOutboxEntry) {
      if (!account || viewer !== account) return false;
      const queue=entries.get(key)??EMPTY;
      const total=[...entries.values()].reduce((sum,items)=>sum+items.length,0);
      if(queue.length>=SUPPORT_OUTBOX_LIMIT || total>=100 || queue.some(item=>item.requestId===entry.requestId)) return false;
      entries.set(key,[...queue,entry]);
      notify();
      return true;
    },
    clear(viewer: string, key: string) {
      if (account && viewer === account && entries.delete(key)) notify();
    },
    update(viewer: string, key: string, requestId: string, change: (entry: SupportOutboxEntry) => SupportOutboxEntry | null) {
      if (!account || viewer !== account) return false;
      const queue=entries.get(key);
      const existing=queue?.find(item=>item.requestId===requestId);
      if (!queue || !existing) return false;
      const next=change(existing);
      if(next===existing)return false;
      const updated=next?queue.map(item=>item===existing?next:item):queue.filter(item=>item!==existing);
      if(updated.length)entries.set(key,updated);else entries.delete(key);
      notify();
      return true;
    },
  };
}
export const supportOutbox = createSupportOutboxStore();
