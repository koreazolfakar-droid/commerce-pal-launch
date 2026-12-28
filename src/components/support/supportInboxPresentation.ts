/**
 * Presentation helpers for the support inbox and chat surfaces.
 * Pure functions only: no network, no storage, no customer data leaves the page.
 */

/** Up to two initials from a display name; falls back to the e-mail's first letter. */
export function supportInitials(name?: string | null, email?: string | null) {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (Array.from(words[0])[0] + Array.from(words[1])[0]).toUpperCase();
  if (words.length === 1) return Array.from(words[0]).slice(0, 2).join("").toUpperCase();
  const mail = (email ?? "").trim();
  return mail ? Array.from(mail)[0].toUpperCase() : "SC";
}

/** Stable hue per customer so the same person keeps the same avatar colour. */
export function supportAvatarHue(id: string) {
  // FNV-1a with a final mix, so ids that differ by one character still spread out.
  let hash = 0x811c9dc5;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x45d9f3b);
  hash ^= hash >>> 16;
  return (hash >>> 0) % 360;
}

export type SupportWaitTone = "fresh" | "due" | "late";

/** Minutes a customer has been waiting since their latest message. */
export function supportWaitingMinutes(createdAt: string, now: number) {
  const sent = new Date(createdAt).getTime();
  if (!Number.isFinite(sent)) return 0;
  return Math.max(0, Math.floor((now - sent) / 60000));
}

/** Under 15 minutes is on time, under an hour is due, longer is late. */
export function supportWaitTone(minutes: number): SupportWaitTone {
  return minutes < 15 ? "fresh" : minutes < 60 ? "due" : "late";
}

/** Compact, localized waiting label: "now", "12m", "3h 05m", "2d". */
export function supportWaitLabel(minutes: number, ar: boolean) {
  if (minutes < 1) return ar ? "الآن" : "now";
  if (minutes < 60) return ar ? `${minutes} د` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = String(minutes % 60).padStart(2, "0");
    return ar ? `${hours} س ${rest} د` : `${hours}h ${rest}m`;
  }
  const days = Math.floor(hours / 24);
  return ar ? `${days} ي` : `${days}d`;
}

export type SupportInboxSort = "recent" | "waiting";

type SortableRow = {
  sender: string;
  created_at: string;
  closed?: boolean;
  blocked?: boolean;
  pinned?: boolean;
};

/** Whether the customer spoke last on an open, unblocked conversation. */
export function supportAwaitsReply(row: SortableRow) {
  return row.sender === "customer" && !row.closed && !row.blocked;
}

/**
 * "waiting" puts conversations that await a reply first, longest wait first,
 * keeping pinned rows on top. "recent" keeps the server order untouched.
 */
export function sortSupportInbox<T extends SortableRow>(rows: T[], sort: SupportInboxSort): T[] {
  if (sort === "recent") return rows;
  const time = (row: T) => new Date(row.created_at).getTime() || 0;
  return [...rows].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    const waitingA = supportAwaitsReply(a);
    const waitingB = supportAwaitsReply(b);
    if (waitingA !== waitingB) return waitingA ? -1 : 1;
    return waitingA ? time(a) - time(b) : time(b) - time(a);
  });
}

const SORT_KEY = "space-call:support-inbox-sort";

/** Per-browser preference only; no account data is stored. */
export function readSupportInboxSort(): SupportInboxSort {
  try {
    return window.localStorage.getItem(SORT_KEY) === "waiting" ? "waiting" : "recent";
  } catch {
    return "recent";
  }
}

export function writeSupportInboxSort(sort: SupportInboxSort) {
  try {
    window.localStorage.setItem(SORT_KEY, sort);
  } catch {
    /* Storage can be unavailable in private modes; the choice still applies for this visit. */
  }
}

/** Wide enough for the inbox, the conversation and the customer panel side by side. */
export const SUPPORT_PROFILE_DOCK_QUERY = "(min-width: 1536px)";
const PROFILE_DOCK_KEY = "space-call:support-profile-dock";

/** Whether the customer panel opens with the conversation: on wide screens, unless staff closed it. */
export function supportProfileDocked() {
  if (typeof window === "undefined" || !window.matchMedia?.(SUPPORT_PROFILE_DOCK_QUERY).matches)
    return false;
  try {
    return window.localStorage.getItem(PROFILE_DOCK_KEY) !== "closed";
  } catch {
    return true;
  }
}

/** Remembers the choice made on a wide screen; smaller screens open the panel on request only. */
export function writeSupportProfileDocked(open: boolean) {
  if (!window.matchMedia?.(SUPPORT_PROFILE_DOCK_QUERY).matches) return;
  try {
    window.localStorage.setItem(PROFILE_DOCK_KEY, open ? "open" : "closed");
  } catch {
    /* Storage can be unavailable in private modes; the choice still applies for this visit. */
  }
}
