import { supportOutbox } from "./supportOutbox.ts";

// Unsaved staff messages are kept only in this tab's memory, never in browser
// storage or the database. Auth changes synchronously discard the old account.
export function createSupportDraftStore() {
  let account: string | null = null;
  const drafts = new Map<string, string>();
  return {
    setAccount(next: string | null) {
      if (next !== account) { drafts.clear(); account = next; }
    },
    read(viewerId: string, customerId: string) {
      return account && viewerId === account ? drafts.get(customerId) ?? "" : "";
    },
    write(viewerId: string, customerId: string, value: string) {
      if (!account || viewerId !== account || !customerId) return;
      drafts.delete(customerId);
      if (!value.trim()) return;
      drafts.set(customerId, value.slice(0, 2000));
      // Bound the amount of unsent message data retained during a long session.
      if (drafts.size > 100) {
        const oldest = drafts.keys().next().value;
        if (oldest !== undefined) drafts.delete(oldest);
      }
    },
  };
}

const drafts = createSupportDraftStore();
export function setSupportDraftAccount(account: string | null) {
  if (typeof window !== "undefined") {
    drafts.setAccount(account);
    supportOutbox.setAccount(account);
  }
}
export function readSupportDraft(viewerId: string, customerId: string) {
  return typeof window === "undefined" ? "" : drafts.read(viewerId, customerId);
}
export function writeSupportDraft(viewerId: string, customerId: string, value: string) {
  if (typeof window !== "undefined") drafts.write(viewerId, customerId, value);
}
